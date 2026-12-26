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

const PLATFORM_NAME = '小红书';
const ORIGIN = 'https://creator.xiaohongshu.com';
const LOGIN_URL = `${ORIGIN}/login`;
const PUBLISH_URL = `${ORIGIN}/publish/publish?from=homepage&target=video`;

function chars(value) {
  return Array.from(String(value ?? ''));
}

/** XHS video titles are limited to 20 characters. */
export function adaptXiaohongshuTitle(title) {
  return chars(String(title ?? '').trim()).slice(0, 20).join('');
}

function isXhsHost(url) {
  try {
    return new URL(url).hostname === 'creator.xiaohongshu.com';
  } catch {
    return false;
  }
}

async function xhsLoginUiVisible(page) {
  if (!page || page.isClosed()) return false;
  try {
    const url = new URL(page.url());
    if (url.hostname !== 'creator.xiaohongshu.com') return false;
    if (url.pathname.startsWith('/login')) return true;
    const box = page.locator("div[class*='login-box']").first();
    return await box.isVisible().catch(() => false);
  } catch {
    return false;
  }
}

async function xhsLoginCompleted(page) {
  if (!page || page.isClosed()) return false;
  if (!isXhsHost(page.url())) return false;
  try {
    const url = new URL(page.url());
    if (url.pathname.startsWith('/login')) return false;
    return !(await xhsLoginUiVisible(page));
  } catch {
    return false;
  }
}

async function findUploadInput(page) {
  if (!page || page.isClosed()) return null;
  const candidates = [
    page.locator("div[class^='upload-content'] input[class='upload-input']").first(),
    page.locator('input.upload-input').first(),
    page.locator('input[type="file"][accept*="video"]').first(),
    page.locator("div[class^='upload-content'] input[type='file']").first(),
  ];
  for (const candidate of candidates) {
    if ((await candidate.count().catch(() => 0)) > 0) return candidate;
  }
  return null;
}

function isPublishedUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'creator.xiaohongshu.com' && parsed.pathname.includes('/publish/success');
  } catch {
    return false;
  }
}

function isLoginError(error) {
  return error?.code === 'SESSION_EXPIRED' || error?.code === 'XHS_SESSION_EXPIRED';
}

async function readFeedback(page) {
  if (!page || page.isClosed()) return '';
  const selectors = ['.d-toast', '.d-message', '.d-modal', '[class*="toast"]', '[role="alert"]'];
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
    isLoggedIn: xhsLoginCompleted,
    prompt: '请在弹出的浏览器窗口中用小红书 App 扫码登录（按页面提示切换「扫一扫」）…',
  });
}

export async function checkLoginWithBrowser({ config, profileDir, signal }) {
  return probeLogin({
    config,
    profileDir,
    signal,
    platformName: PLATFORM_NAME,
    startUrl: PUBLISH_URL,
    probe: async (context) => {
      for (const candidate of context.pages()) {
        if (candidate.isClosed()) continue;
        if (await xhsLoginUiVisible(candidate)) return 'login';
      }
      for (const candidate of context.pages()) {
        if (candidate.isClosed()) continue;
        if (await findUploadInput(candidate)) return 'loggedIn';
        const titleInput = candidate.locator('input[placeholder*="填写标题"]').first();
        if (await titleInput.isVisible().catch(() => false)) return 'loggedIn';
      }
      return null;
    },
  });
}

async function waitForUploadInput(page, { config, signal, session, progress }) {
  const startedAt = Date.now();
  const deadline = startedAt + config.formTimeoutMs;
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await xhsLoginUiVisible(page)) {
      throw new DriverError('小红书登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    const input = await findUploadInput(page);
    if (input) return input;
    await pause(config.pollIntervalMs, signal);
  }
  throw new DriverError(
    '等待小红书视频上传入口超时。可能是登录失效、网络较慢或页面结构变化，请打开浏览器查看后重试。',
    'UPLOAD_ENTRY_TIMEOUT',
  );
}

async function waitForUploadReady(page, { config, signal, session, startedAt, progress }) {
  const titleInput = page.locator('input[placeholder*="填写标题"]').first();
  const deadline = startedAt + config.uploadTimeoutMs;
  let lastNoteAt = 0;
  let lastPercent = null;

  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await xhsLoginUiVisible(page)) {
      throw new DriverError('小红书登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    if (await visibleText(page, /上传失败|上传出错|文件格式不支持|文件过大/)) {
      throw new DriverError('小红书视频上传失败，请检查文件格式、大小或网络后重试。', 'UPLOAD_FAILED');
    }

    const preview = page.locator("[class*='preview-new']").filter({ visible: true }).first();
    const hasPreview = (await preview.count().catch(() => 0)) > 0;
    if (hasPreview) {
      const text = await preview.innerText({ timeout: 1000 }).catch(() => '');
      if (/上传成功|分辨率|重新上传|编辑封面|已上传|已选择|100%/.test(text)) return titleInput;
      const percentMatch = text.match(/(\d{1,3})\s*%/);
      const percent = percentMatch ? Number(percentMatch[1]) : null;
      const now = Date.now();
      if (percent !== null && (percent !== lastPercent || now - lastNoteAt > 8000)) {
        lastPercent = percent;
        lastNoteAt = now;
        progress('uploading', `小红书视频上传中 ${percent}%，请保持浏览器窗口开启…`);
      }
    } else if ((await titleInput.count().catch(() => 0)) > 0 && (await titleInput.isVisible().catch(() => false))) {
      // Reference fallback: the title field appearing with no preview DOM means
      // the form has transitioned to the editing stage.
      return titleInput;
    }

    if (Date.now() - lastNoteAt > 15_000) {
      lastNoteAt = Date.now();
      progress('uploading', '小红书视频上传中，请保持浏览器窗口开启…');
    }
    await pause(config.pollIntervalMs, signal);
  }
  throw new DriverError(
    '等待小红书视频上传完成超时。请检查网络、视频大小或查看浏览器中的小红书页面提示。',
    'UPLOAD_TIMEOUT',
  );
}

async function fillXhsMeta(page, task, { signal, progress }) {
  const titleInput = page.locator('input[placeholder*="填写标题"]').first();
  const title = adaptXiaohongshuTitle(task.title);
  await titleInput.fill(title);
  const actualTitle = await titleInput.inputValue().catch(() => '');
  if (actualTitle !== title) {
    throw new DriverError('小红书标题没有完整写入表单，请重试。', 'FORM_FILL_FAILED', {
      detail: `expected=${title} actual=${actualTitle}`,
    });
  }

  const descEditor = page.locator('p[data-placeholder*="输入正文描述"]').first();
  await descEditor.waitFor({ state: 'visible', timeout: 30_000 });
  await descEditor.click();
  await page.keyboard.press('Backspace');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.press('Delete');
  if (task.description) await page.keyboard.insertText(task.description);
  await page.keyboard.press('Enter');

  for (const tag of task.tags.slice(0, 10)) {
    throwIfAborted(signal);
    const typed = `#${tag}`;
    try {
      await page.keyboard.type(typed, { delay: 30 });
      await page.locator('#creator-editor-topic-container').waitFor({ state: 'visible', timeout: 6000 });
      const first = page.locator('#creator-editor-topic-container .item').first();
      await first.waitFor({ state: 'visible', timeout: 4000 });
      await first.click();
      await pause(180, signal);
    } catch (error) {
      if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
      if (isClosedError(error)) throw error;
      // The suggestion endpoint can be slow or return no match. Remove the
      // unfilled "#tag" text so it doesn't pollute the post body.
      for (let i = 0; i < chars(typed).length; i += 1) {
        await page.keyboard.press('Backspace').catch(() => {});
      }
      progress(undefined, undefined, `小红书话题「${tag}」未出现联想候选，已跳过`, 'warn');
    }
  }
}

async function findEnabledPublishButton(page) {
  if (!page || page.isClosed()) return null;
  try {
    const buttons = page.locator('button').filter({ hasText: '发布' }).filter({ visible: true });
    const count = Math.min(await buttons.count().catch(() => 0), 8);
    for (let i = 0; i < count; i += 1) {
      const button = buttons.nth(i);
      if (!(await button.isEnabled().catch(() => false))) continue;
      const text = (await button.innerText().catch(() => '')).trim();
      if (text.includes('发布') && text.length <= 12) return button;
    }
  } catch {
    // Retry on next tick.
  }
  return null;
}

async function submitXhs(page, { config, signal, session, progress }) {
  let deadline = Date.now() + config.publishTimeoutMs;
  let clicked = false;
  let gateExtended = false;
  let lastGateMessage = 0;

  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (isPublishedUrl(page.url())) return page.url();
    if (await xhsLoginUiVisible(page)) {
      throw new DriverError('小红书登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }

    if (await detectVerificationGate(page)) {
      if (!gateExtended) {
        gateExtended = true;
        deadline = Math.max(deadline, Date.now() + config.verificationTimeoutMs);
        await page.bringToFront().catch(() => {});
        progress(
          'publishing',
          '小红书要求完成额外安全验证，请在浏览器窗口中按提示操作…',
          '检测到小红书安全验证，等待你在浏览器中完成（不会自动绕过）；已延长等待时间',
          'warn',
        );
        lastGateMessage = Date.now();
      } else if (Date.now() - lastGateMessage > 20_000) {
        lastGateMessage = Date.now();
        progress('publishing', '正在等待你在浏览器窗口中完成小红书安全验证…');
      }
      await pause(800, signal);
      continue;
    }

    if (!clicked) {
      const button = await findEnabledPublishButton(page);
      if (button) {
        try {
          await button.click({ timeout: 5000 });
          clicked = true;
        } catch (error) {
          if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
          if (/closed/i.test(String(error?.message ?? ''))) throw error;
          await pause(600, signal);
          continue;
        }
      }
    }
    await pause(500, signal);
  }

  if (isPublishedUrl(page.url())) return page.url();
  const feedback = await readFeedback(page);
  const suffix = feedback ? `小红书页面提示：${shorten(feedback, 200)}` : '请打开浏览器查看小红书的提示。';
  if (clicked) {
    throw new DriverError(
      `已点击小红书“发布”，但在限定时间内没有检测到发布成功页。${suffix}`,
      'PUBLISH_UNCONFIRMED',
    );
  }
  throw new DriverError(`未能提交小红书发布：没有找到可点击的“发布”按钮。${suffix}`, 'PUBLISH_BUTTON_MISSING');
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
    progress('preparing', '正在启动浏览器…', '正在启动浏览器，准备发布小红书视频');
    handle = await launchSession({ profileDir, config, signal, platformName: PLATFORM_NAME });
    const { page, session } = handle;
    if (!fs.existsSync(videoPath)) {
      throw new DriverError('找不到要发布的视频文件，可能已被移动或删除。', 'VIDEO_MISSING');
    }

    progress('preparing', '正在打开小红书创作服务平台…');
    await gotoPage(page, PUBLISH_URL, { config, signal, session, platformName: PLATFORM_NAME });
    await pause(1500, signal);
    ensureSessionOpen(session, signal);
    if (await xhsLoginUiVisible(page)) {
      throw new DriverError('小红书登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }

    const uploadInput = await waitForUploadInput(page, { config, signal, session, progress });
    progress('uploading', '正在选择视频并开始上传…', '已找到上传入口，开始上传小红书视频');
    await uploadInput.setInputFiles(videoPath);
    const startedAt = Date.now();
    progress('uploading', '小红书视频上传中，请保持浏览器窗口开启…');

    await waitForUploadReady(page, { config, signal, session, startedAt, progress });
    progress('uploading', '小红书视频已就绪，正在填写标题、正文和话题…', '开始填写小红书标题、正文和话题');
    await fillXhsMeta(page, task, { signal, progress });
    progress('editing', '小红书内容已填好，正在做发布前检查…', '小红书标题、正文和话题填写完成');

    if (task.mode === 'confirm') {
      progress(
        'awaiting_confirm',
        '小红书视频和文案已就绪。请在浏览器中检查，然后回到这里点击“确认发布”。',
        '内容已填好，等待你在控制台确认发布（也可以直接在小红书浏览器中点击发布）',
      );
      const confirmation = await waitForUserConfirmation({
        config,
        signal,
        session,
        page,
        getTask,
        progress,
        isPublished: async (candidate) => isPublishedUrl(candidate.url()),
        platformName: PLATFORM_NAME,
      });
      if (confirmation.manual) return { resultUrl: confirmation.resultUrl, viaManual: true };
      progress('publishing', '已收到确认，正在提交小红书发布…', '已收到你的确认，开始提交小红书发布');
    } else {
      progress('publishing', '全自动模式：正在提交小红书发布…', '全自动模式：开始提交小红书发布');
    }

    const resultUrl = await submitXhs(page, { config, signal, session, progress });
    progress(undefined, '小红书发布成功，正在保存结果…', '检测到小红书发布成功，正在保存结果');
    await sleep(1200).catch(() => {});
    return { resultUrl, viaManual: false };
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    flowError = normalizeUnexpectedError(error, PLATFORM_NAME);
    if (isLoginError(flowError)) {
      flowError = new DriverError('小红书登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED', {
        detail: flowError.detail,
        cause: flowError.cause,
      });
    }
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

const NOTE_PUBLISH_URL = `${ORIGIN}/publish/publish?from=homepage&target=image`;

async function findImageUploadInput(page) {
  if (!page || page.isClosed()) return null;
  const candidates = [
    page.locator('input[type="file"][accept*="image"]').first(),
    page.locator("div[class^='upload-content'] input[class='upload-input']").first(),
    page.locator('input[type="file"][multiple]').first(),
  ];
  for (const candidate of candidates) {
    if ((await candidate.count().catch(() => 0)) > 0) return candidate;
  }
  return null;
}

async function waitForImageUploadInput(page, { config, signal, session }) {
  const deadline = Date.now() + config.formTimeoutMs;
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await xhsLoginUiVisible(page)) {
      throw new DriverError('小红书登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    const input = await findImageUploadInput(page);
    if (input) return input;
    await pause(config.pollIntervalMs, signal);
  }
  throw new DriverError(
    '等待小红书图文上传入口超时。可能是登录失效、网络较慢或页面结构变化，请打开浏览器查看后重试。',
    'UPLOAD_ENTRY_TIMEOUT',
  );
}

async function waitForNoteUploadReady(page, { config, signal, session, startedAt, progress }) {
  const titleInput = page.locator('input[placeholder*="填写标题"]').first();
  const deadline = startedAt + config.uploadTimeoutMs;
  let lastNoteAt = 0;
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await xhsLoginUiVisible(page)) {
      throw new DriverError('小红书登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    if (await visibleText(page, /上传失败|上传出错|图片格式不支持|图片过大/)) {
      throw new DriverError('小红书图片上传失败，请检查图片格式、大小或网络后重试。', 'UPLOAD_FAILED');
    }
    if ((await titleInput.count().catch(() => 0)) > 0 && (await titleInput.isVisible().catch(() => false))) {
      return titleInput;
    }
    if (Date.now() - lastNoteAt > 15_000) {
      lastNoteAt = Date.now();
      progress('uploading', '小红书图片上传中，请保持浏览器窗口开启…');
    }
    await pause(config.pollIntervalMs, signal);
  }
  throw new DriverError(
    '等待小红书图片上传完成超时。请检查网络、图片大小或查看浏览器中的小红书页面提示。',
    'UPLOAD_TIMEOUT',
  );
}

export async function publishImageText({
  config,
  task,
  imagePaths,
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
    progress('preparing', '正在启动浏览器…', '正在启动浏览器，准备发布小红书图文笔记');
    handle = await launchSession({ profileDir, config, signal, platformName: PLATFORM_NAME });
    const { page, session } = handle;
    const paths = Array.isArray(imagePaths) ? imagePaths : [];
    if (paths.length === 0) throw new DriverError('找不到要发布的小红书图片。', 'IMAGES_MISSING');
    for (const imagePath of paths) {
      if (!fs.existsSync(imagePath)) {
        throw new DriverError('找不到要发布的小红书图片，可能已被移动或删除。', 'IMAGES_MISSING');
      }
    }

    progress('preparing', '正在打开小红书图文发布页…');
    await gotoPage(page, NOTE_PUBLISH_URL, { config, signal, session, platformName: PLATFORM_NAME });
    await pause(1500, signal);
    ensureSessionOpen(session, signal);
    if (await xhsLoginUiVisible(page)) {
      throw new DriverError('小红书登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }

    const uploadInput = await waitForImageUploadInput(page, { config, signal, session });
    progress('uploading', `正在上传 ${paths.length} 张图片…`, `已找到图文上传入口，开始上传 ${paths.length} 张图片`);
    await uploadInput.setInputFiles(paths);
    const startedAt = Date.now();
    await waitForNoteUploadReady(page, { config, signal, session, startedAt, progress });
    progress('uploading', '小红书图片已就绪，正在填写标题、正文和话题…', '开始填写小红书图文标题、正文和话题');
    await fillXhsMeta(page, task, { signal, progress });
    progress('editing', '小红书图文已填好，正在做发布前检查…', '小红书图文标题、正文和话题填写完成');

    if (task.mode === 'confirm') {
      progress(
        'awaiting_confirm',
        '小红书图片和文案已就绪。请在浏览器中检查，然后回到这里点击“确认发布”。',
        '小红书图文内容已填好，等待你在控制台确认发布（也可以直接在小红书浏览器中点击发布）',
      );
      const confirmation = await waitForUserConfirmation({
        config,
        signal,
        session,
        page,
        getTask,
        progress,
        isPublished: async (candidate) => isPublishedUrl(candidate.url()),
        platformName: PLATFORM_NAME,
      });
      if (confirmation.manual) return { resultUrl: confirmation.resultUrl, viaManual: true };
      progress('publishing', '已收到确认，正在提交小红书图文发布…', '已收到你的确认，开始提交小红书图文发布');
    } else {
      progress('publishing', '全自动模式：正在提交小红书图文发布…', '全自动模式：开始提交小红书图文发布');
    }

    const resultUrl = await submitXhs(page, { config, signal, session, progress });
    progress(undefined, '小红书图文笔记发布成功，正在保存结果…', '检测到小红书图文笔记发布成功，正在保存结果');
    await sleep(1200).catch(() => {});
    return { resultUrl, viaManual: false };
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    flowError = normalizeUnexpectedError(error, PLATFORM_NAME);
    if (isLoginError(flowError)) {
      flowError = new DriverError('小红书登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED', {
        detail: flowError.detail,
        cause: flowError.cause,
      });
    }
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
