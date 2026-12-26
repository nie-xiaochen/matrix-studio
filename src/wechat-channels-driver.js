import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  DriverError,
  abortError,
  detectVerificationGate,
  ensureSessionOpen,
  gotoPage,
  isAbortLike,
  isClosedError,
  launchSession,
  normalizeUnexpectedError,
  pause,
  probeLogin,
  runLoginFlow,
  shorten,
  throwIfAborted,
  visibleText,
  waitForUserConfirmation,
} from './platform-kit.js';

const PLATFORM_NAME = '微信视频号';
const LOGIN_URL = 'https://channels.weixin.qq.com';
const HOME_URL = 'https://channels.weixin.qq.com/platform';
const UPLOAD_URL = 'https://channels.weixin.qq.com/platform/post/create';

/**
 * The short title field on Channels requires 6–16 characters. The reference
 * implementation uses the stricter 7–15 range, strips unsupported punctuation
 * and pads short titles so submission validation doesn't reject them.
 */
export function formatWechatShortTitle(originTitle) {
  const allowedSpecialChars = '《》“”:+?%°';
  const input = Array.from(String(originTitle ?? ''));
  const filtered = [];
  for (const char of input) {
    if (/[\p{L}\p{N}]/u.test(char)) filtered.push(char);
    else if (allowedSpecialChars.includes(char)) filtered.push(char);
    else if (char === ',') filtered.push(' ');
  }
  let value = filtered.join('').trim();
  if (Array.from(value).length > 15) value = Array.from(value).slice(0, 15).join('');
  if (Array.from(value).length < 7) {
    const filler = '，精彩内容分享';
    value = value ? Array.from(value + filler).slice(0, 7).join('') : '精彩视频内容分享';
  }
  return value;
}

function chars(value) {
  return Array.from(String(value ?? ''));
}

async function wechatLoginUiVisible(page) {
  if (!page || page.isClosed()) return false;
  try {
    const url = new URL(page.url());
    if (!url.hostname.endsWith('weixin.qq.com')) return false;
    if (url.pathname.includes('/login')) return true;
    for (const frame of page.frames()) {
      try {
        if (frame.url().includes('open.weixin.qq.com/connect/qrconnect')) return true;
      } catch {
        // Frame might be detached.
      }
    }
    const markers = [
      'div.login-qrcode-wrap',
      'div.qrcode-wrap',
      'img.qrcode',
      'span:has-text("微信扫码登录 视频号助手")',
    ];
    for (const selector of markers) {
      if (await page.locator(selector).first().isVisible().catch(() => false)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function wechatPublishButton(page) {
  return page.getByRole('button', { name: '发表', exact: true }).filter({ visible: true }).first();
}

async function wechatLoggedInProof(page) {
  if (!page || page.isClosed()) return false;
  try {
    const parsed = new URL(page.url());
    if (!parsed.hostname.endsWith('channels.weixin.qq.com')) return false;
    if (await wechatLoginUiVisible(page)) return false;
    if (await page.locator('button.weui-desktop-btn', { hasText: '发表视频' }).first().isVisible().catch(() => false)) {
      return true;
    }
    if (await visibleText(page, /发表视频/)) return true;
    if (await wechatPublishButton(page).isVisible().catch(() => false)) return true;
    if (await page.locator('button:has-text("保存草稿")').filter({ visible: true }).first().isVisible().catch(() => false)) {
      return true;
    }
    if (parsed.pathname.includes('/platform/post/create') || parsed.pathname.includes('/platform/post/list')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function isWechatPublishedPage(page) {
  if (!page || page.isClosed()) return false;
  if (await detectVerificationGate(page)) return false;
  try {
    const parsed = new URL(page.url());
    if (!parsed.hostname.endsWith('channels.weixin.qq.com') || parsed.pathname.includes('/login')) return false;
    if (!parsed.pathname.startsWith('/platform')) return false;
    if (!parsed.pathname.includes('/platform/post/create')) return true;
    // Reference: after a successful publish Channels may stay on create while
    // the publish button disappears.
    return (await wechatPublishButton(page).count().catch(() => 1)) === 0;
  } catch {
    return false;
  }
}

async function readFeedback(page) {
  if (!page || page.isClosed()) return '';
  const selectors = ['.weui-desktop-toast', '.weui-desktop-dialog', '.weui-desktop-tips', '[role="alert"]'];
  const chunks = [];
  for (const selector of selectors) {
    try {
      const items = page.locator(selector).filter({ visible: true });
      const count = Math.min(await items.count(), 3);
      for (let i = 0; i < count; i += 1) {
        const text = shorten(await items.nth(i).innerText({ timeout: 600 }), 200).replace(/\s+/g, ' ');
        if (text && !chunks.includes(text)) chunks.push(text);
      }
    } catch {
      // Best effort only.
    }
  }
  return chunks.join(' | ').slice(0, 500);
}

export async function loginWithBrowser({ config, profileDir, signal, onMessage = () => {} }) {
  return runLoginFlow({
    config,
    profileDir,
    signal,
    onMessage,
    platformName: PLATFORM_NAME,
    startUrl: LOGIN_URL,
    isLoggedIn: wechatLoggedInProof,
    prompt: '请在弹出的浏览器窗口中使用微信扫码登录视频号助手，并在手机上确认…',
  });
}

export async function checkLoginWithBrowser({ config, profileDir, signal }) {
  return probeLogin({
    config,
    profileDir,
    signal,
    platformName: PLATFORM_NAME,
    startUrl: HOME_URL,
    probe: async (context) => {
      for (const candidate of context.pages()) {
        if (candidate.isClosed()) continue;
        if (await wechatLoginUiVisible(candidate)) return 'login';
      }
      for (const candidate of context.pages()) {
        if (await wechatLoggedInProof(candidate)) return 'loggedIn';
      }
      return null;
    },
  });
}

async function dismissWechatSwitchAccountDialog(page) {
  try {
    const cancel = page.locator('.changeAccount-dialog button:has-text("取消")').first();
    if (await cancel.isVisible().catch(() => false)) {
      await cancel.click({ timeout: 2000 }).catch(() => {});
      await pause(300);
      return;
    }
    const close = page.locator('.changeAccount-dialog .weui-desktop-dialog__close-btn').first();
    if (await close.isVisible().catch(() => false)) {
      await close.click({ timeout: 2000 }).catch(() => {});
      await pause(300);
    }
  } catch {
    // Dialog is optional.
  }
}

async function openWechatUploadPage(page, { config, signal, session, progress }) {
  await gotoPage(page, HOME_URL, { config, signal, session, platformName: PLATFORM_NAME });
  await pause(1000, signal);
  if (await wechatLoginUiVisible(page)) {
    throw new DriverError('微信视频号登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
  }
  const entry = page.locator('button.weui-desktop-btn', { hasText: '发表视频' }).first();
  let clickedEntry = false;
  try {
    await entry.waitFor({ state: 'visible', timeout: 25_000 });
    await entry.click({ timeout: 5000 });
    clickedEntry = true;
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) throw error;
    if (await wechatLoginUiVisible(page)) {
      throw new DriverError('微信视频号登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
  }
  if (clickedEntry) {
    try {
      await page.waitForURL((url) => url.pathname.includes('/platform/post/create'), {
        timeout: Math.min(config.navigationTimeoutMs, 30_000),
      });
    } catch (error) {
      if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
      // Keep trying below: Channels occasionally stays on the home shell for a
      // moment before the editor mounts.
    }
  } else {
    await gotoPage(page, UPLOAD_URL, { config, signal, session, platformName: PLATFORM_NAME });
  }
  try {
    await page.waitForLoadState('networkidle', { timeout: 15_000 });
  } catch {
    // The editor is a long-lived SPA; not reaching networkidle is normal.
  }
  if (await wechatLoginUiVisible(page)) {
    throw new DriverError('微信视频号登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
  }
}

async function findWechatFileInput(page) {
  for (const frame of page.frames()) {
    try {
      const input = frame.locator('input[type="file"]').first();
      if ((await input.count().catch(() => 0)) > 0) return input;
    } catch {
      // Frame might have been detached.
    }
  }
  return null;
}

async function waitForWechatFileInput(page, { config, signal, session }) {
  const deadline = Date.now() + config.formTimeoutMs;
  let clickedAgain = false;
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await wechatLoginUiVisible(page)) {
      throw new DriverError('微信视频号登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    const input = await findWechatFileInput(page);
    if (input) return input;
    if (!clickedAgain) {
      try {
        const buttons = page.getByRole('button').filter({ visible: true });
        const count = Math.min(await buttons.count().catch(() => 0), 30);
        for (let i = 0; i < count; i += 1) {
          const text = (await buttons.nth(i).innerText().catch(() => '')).trim();
          if (text.includes('发表视频')) {
            await buttons.nth(i).click({ force: true }).catch(() => {});
            clickedAgain = true;
            break;
          }
        }
      } catch {
        // Retry while the editor shell loads.
      }
    }
    await pause(config.pollIntervalMs, signal);
  }
  throw new DriverError(
    '未找到微信视频号的文件上传框。可能是登录失效、编辑器未加载完成或页面结构变化，请打开浏览器查看后重试。',
    'UPLOAD_ENTRY_TIMEOUT',
  );
}

async function focusWechatEditor(page, { config, signal, session }) {
  const deadline = Date.now() + config.formTimeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await wechatLoginUiVisible(page)) {
      throw new DriverError('微信视频号登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    await dismissWechatSwitchAccountDialog(page);
    const editor = page.locator('div.input-editor').first();
    if (await editor.isVisible().catch(() => false)) {
      try {
        await editor.click({ timeout: 3500 });
        return editor;
      } catch (error) {
        if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
        if (isClosedError(error)) throw error;
        lastError = error;
      }
    }
    await pause(config.pollIntervalMs, signal);
  }
  throw new DriverError(
    '未找到微信视频号的视频描述编辑区，可能仍在上传或页面结构已变化。请打开浏览器查看后重试。',
    'FORM_TIMEOUT',
    { detail: lastError?.message },
  );
}

async function fillWechatMeta(page, task, { config, signal, session, progress }) {
  await focusWechatEditor(page, { config, signal, session });
  if (task.title) await page.keyboard.insertText(String(task.title));
  await page.keyboard.press('Enter');
  for (const tag of task.tags) {
    throwIfAborted(signal);
    await page.keyboard.insertText(`#${tag}`);
    await page.keyboard.press('Space');
  }
  await page.keyboard.press('Enter');
  if (task.description) await page.keyboard.insertText(String(task.description));
  progress(undefined, undefined, '微信视频号标题、话题和描述已填写');
}

async function waitForWechatUploadComplete(page, { config, signal, session, startedAt, progress }) {
  const deadline = startedAt + config.uploadTimeoutMs;
  let lastNote = 0;
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await wechatLoginUiVisible(page)) {
      throw new DriverError('微信视频号登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    if (await visibleText(page, /管理员微信扫码|管理员.*验证|实名验证/)) {
      throw new DriverError(
        '微信视频号要求管理员完成实名验证。请在浏览器窗口中按提示完成后再重试。',
        'VERIFICATION_REQUIRED',
      );
    }
    if (await visibleText(page, /上传失败|视频上传失败|上传出错/)) {
      throw new DriverError('微信视频号视频上传失败，请检查文件格式、大小或网络后重试。', 'UPLOAD_FAILED');
    }
    const button = page.locator('div.form-btns button:has-text("发表"):visible').first();
    if ((await button.count().catch(() => 0)) > 0) {
      const disabled = await button.isDisabled().catch(() => true);
      const className = (await button.getAttribute('class').catch(() => '')) ?? '';
      if (!disabled && !className.includes('weui-desktop-btn_disabled')) return;
    }
    if (Date.now() - lastNote > 15_000) {
      lastNote = Date.now();
      progress('uploading', '微信视频号视频上传中，请保持浏览器窗口开启…');
    }
    await pause(config.pollIntervalMs, signal);
  }
  throw new DriverError(
    '等待微信视频号视频上传完成超时。请检查网络、视频大小或查看浏览器中的视频号页面提示。',
    'UPLOAD_TIMEOUT',
  );
}

async function applyWechatShortTitle(page, task, { signal, progress }) {
  throwIfAborted(signal);
  const value = formatWechatShortTitle(task.title);
  let field = page.locator('input[placeholder="填写短标题有机会获得更多流量"]').first();
  if ((await field.count().catch(() => 0)) === 0) {
    field = page
      .getByText('短标题', { exact: true })
      .locator('..')
      .locator('xpath=following-sibling::div')
      .locator('span input[type="text"]')
      .first();
  }
  if ((await field.count().catch(() => 0)) === 0) {
    progress(undefined, undefined, '未找到微信视频号短标题输入框，已跳过（不阻断发布）', 'warn');
    return;
  }
  try {
    await field.fill(value);
    progress(
      undefined,
      undefined,
      `微信视频号短标题已填写（${chars(value).length} 字）：${value}`,
    );
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) throw error;
    progress(undefined, undefined, '微信视频号短标题填写失败，已跳过（不阻断发布）', 'warn');
  }
}

async function submitWechat(page, { config, signal, session, progress }) {
  let deadline = Date.now() + config.publishTimeoutMs;
  let clicked = false;
  let gateExtended = false;
  let lastGateNote = 0;

  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await wechatLoginUiVisible(page)) {
      throw new DriverError('微信视频号登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    if (await detectVerificationGate(page)) {
      const now = Date.now();
      if (!gateExtended) {
        gateExtended = true;
        deadline = Math.max(deadline, now + config.verificationTimeoutMs);
        await page.bringToFront().catch(() => {});
        progress(
          'publishing',
          '微信视频号要求完成额外安全验证，请在浏览器窗口中按提示操作…',
          '检测到微信视频号安全验证，等待你在浏览器中完成（不会自动绕过）；已延长等待时间',
          'warn',
        );
        lastGateNote = now;
      } else if (now - lastGateNote > 20_000) {
        lastGateNote = now;
        progress('publishing', '正在等待你在浏览器窗口中完成微信视频号安全验证…');
      }
      await pause(800, signal);
      continue;
    }
    if (await isWechatPublishedPage(page)) return page.url();

    if (!clicked) {
      await dismissWechatSwitchAccountDialog(page);
      const button = wechatPublishButton(page);
      if ((await button.count().catch(() => 0)) > 0 && (await button.isEnabled().catch(() => true))) {
        try {
          await button.click({ timeout: 4000 });
          clicked = true;
        } catch (error) {
          if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
          if (isClosedError(error)) throw error;
          try {
            await button.evaluate((element) => element.click());
            clicked = true;
          } catch (innerError) {
            if (isAbortLike(innerError) || signal?.aborted) throw abortError(signal?.reason ?? innerError);
            await pause(600, signal);
            continue;
          }
        }
      }
    }
    await pause(600, signal);
  }

  if (await isWechatPublishedPage(page)) return page.url();
  const feedback = await readFeedback(page);
  const suffix = feedback ? `视频号页面提示：${shorten(feedback, 200)}` : '请打开浏览器查看视频号的提示。';
  if (clicked) {
    throw new DriverError(
      `已点击微信视频号“发表”，但在限定时间内没有确认发布成功。${suffix}`,
      'PUBLISH_UNCONFIRMED',
    );
  }
  throw new DriverError(`未能提交微信视频号发布：没有找到可点击的“发表”按钮。${suffix}`, 'PUBLISH_BUTTON_MISSING');
}

export async function publishVideo({
  config,
  task,
  videoPath,
  profileDir,
  screenshotPath,
  signal,
  onProgress = () => {},
  getTask,
}) {
  const progress = (status, message, log, level = 'info') => {
    onProgress({ status: status || undefined, message, log, logLevel: level });
  };
  let handle;
  let flowError = null;
  try {
    progress('preparing', '正在启动浏览器…', '正在启动浏览器，准备发布微信视频号视频');
    handle = await launchSession({ profileDir, config, signal, platformName: PLATFORM_NAME });
    const { page, session } = handle;
    if (!fs.existsSync(videoPath)) {
      throw new DriverError('找不到要发布的视频文件，可能已被移动或删除。', 'VIDEO_MISSING');
    }

    progress('preparing', '正在打开微信视频号助手…');
    await openWechatUploadPage(page, { config, signal, session, progress });

    const fileInput = await waitForWechatFileInput(page, { config, signal, session });
    progress('uploading', '正在选择视频并开始上传…', '已找到上传入口，开始上传微信视频号视频');
    await fileInput.setInputFiles(videoPath);
    const startedAt = Date.now();
    progress('uploading', '微信视频号视频上传中，请保持浏览器窗口开启…');

    await fillWechatMeta(page, task, { config, signal, session, progress });
    await waitForWechatUploadComplete(page, { config, signal, session, startedAt, progress });
    await applyWechatShortTitle(page, task, { signal, progress });
    progress('editing', '微信视频号视频上传完成，内容已就绪…', '微信视频号标题、描述、话题和短标题已设置');

    if (task.mode === 'confirm') {
      progress(
        'awaiting_confirm',
        '微信视频号视频和文案已就绪。请在浏览器中检查，然后回到这里点击“确认发布”。',
        '内容已填好，等待你在控制台确认发布（也可以直接在微信视频号浏览器中点击发表）',
      );
      const confirmation = await waitForUserConfirmation({
        config,
        signal,
        session,
        page,
        getTask,
        progress,
        isPublished: isWechatPublishedPage,
        platformName: PLATFORM_NAME,
      });
      if (confirmation.manual) return { resultUrl: confirmation.resultUrl, viaManual: true };
      progress('publishing', '已收到确认，正在提交微信视频号发布…', '已收到你的确认，开始提交微信视频号发布');
    } else {
      progress('publishing', '全自动模式：正在提交微信视频号发布…', '全自动模式：开始提交微信视频号发布');
    }

    const resultUrl = await submitWechat(page, { config, signal, session, progress });
    progress(undefined, '微信视频号发布成功，正在保存结果…', '检测到微信视频号发布成功，正在保存结果');
    await sleep(1500).catch(() => {});
    return { resultUrl, viaManual: false };
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    flowError = normalizeUnexpectedError(error, PLATFORM_NAME);
    if (
      screenshotPath &&
      handle &&
      !handle.session.closed &&
      !handle.page.isClosed() &&
      !['SESSION_EXPIRED', 'BROWSER_CLOSED'].includes(flowError.code)
    ) {
      try {
        await handle.page.screenshot({ path: screenshotPath, fullPage: false, timeout: 4000 });
      } catch {
        // Diagnostics only.
      }
    }
    throw flowError;
  } finally {
    await handle?.close();
  }
}
