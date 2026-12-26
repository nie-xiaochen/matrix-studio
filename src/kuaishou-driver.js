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

const PLATFORM_NAME = '快手';
const UPLOAD_URL = 'https://cp.kuaishou.com/article/publish/video';
const LOGIN_URL =
  'https://passport.kuaishou.com/pc/account/login/?sid=kuaishou.web.cp.api&callback=https%3A%2F%2Fcp.kuaishou.com%2Frest%2Finfra%2Fsts%3FfollowUrl%3Dhttps%253A%252F%252Fcp.kuaishou.com%252Farticle%252Fpublish%252Fvideo%26setRootDomain%3Dtrue';

/** Kuaishou's web upload has one caption field; keep title as the first line. */
export function buildKuaishouCaption(task) {
  const title = String(task?.title ?? '').trim();
  const description = String(task?.description ?? '').trim();
  if (!title) return description;
  if (!description) return title;
  if (description === title) return title;
  return `${title}\n${description}`;
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function isKsUploadUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'cp.kuaishou.com' && parsed.pathname.includes('/article/publish/video');
  } catch {
    return false;
  }
}

function isKsPublishedUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'cp.kuaishou.com' && parsed.pathname.includes('/article/manage/video');
  } catch {
    return false;
  }
}

async function ksLoginUiVisible(page) {
  if (!page || page.isClosed()) return false;
  const host = hostOf(page.url());
  if (host === 'passport.kuaishou.com') return true;
  try {
    return await page.getByText('立即登录', { exact: true }).filter({ visible: true }).first().isVisible().catch(() => false);
  } catch {
    return false;
  }
}

function ksUploadButton(page) {
  return page.locator("button[class^='_upload-btn']").first();
}

async function ksLoggedInProof(page) {
  if (!page || page.isClosed()) return false;
  if (await ksLoginUiVisible(page)) return false;
  if (!isKsUploadUrl(page.url())) return false;
  return await ksUploadButton(page).isVisible().catch(() => false);
}

async function readFeedback(page) {
  if (!page || page.isClosed()) return '';
  const selectors = ['.ant-message-notice', '.ant-modal-confirm-content', '[role="alert"]', '.ant-notification-notice'];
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
    isLoggedIn: ksLoggedInProof,
    prompt: '请在弹出的浏览器窗口中用快手 App 扫码登录快手创作者平台…',
  });
}

export async function checkLoginWithBrowser({ config, profileDir, signal }) {
  return probeLogin({
    config,
    profileDir,
    signal,
    platformName: PLATFORM_NAME,
    startUrl: UPLOAD_URL,
    probe: async (context) => {
      for (const candidate of context.pages()) {
        if (candidate.isClosed()) continue;
        if (await ksLoginUiVisible(candidate)) return 'login';
      }
      for (const candidate of context.pages()) {
        if (await ksLoggedInProof(candidate)) return 'loggedIn';
      }
      return null;
    },
  });
}

async function waitForUploadButton(page, { config, signal, session }) {
  const deadline = Date.now() + config.formTimeoutMs;
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await ksLoginUiVisible(page)) {
      throw new DriverError('快手登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    const button = ksUploadButton(page);
    if (await button.isVisible().catch(() => false)) return button;
    await pause(config.pollIntervalMs, signal);
  }
  throw new DriverError(
    '等待快手视频上传入口超时。可能是登录失效、网络较慢或页面结构变化，请打开浏览器查看后重试。',
    'UPLOAD_ENTRY_TIMEOUT',
  );
}

async function closeKsGuideOverlays(page) {
  try {
    const known = page.locator('button:has-text("我知道了")').filter({ visible: true }).first();
    if (await known.count().catch(() => 0)) await known.click({ timeout: 2000 }).catch(() => {});
  } catch {
    // Overlay is optional.
  }
  try {
    await page.evaluate(() => {
      document.getElementById('react-joyride-portal')?.remove();
      document.querySelectorAll('.react-joyride__spotlight').forEach((element) => element.remove());
    });
  } catch {
    // DOM may be navigating during upload.
  }
}

async function findKsDescriptionEditor(page, { signal }) {
  const label = page.getByText('描述').first();
  const strategies = [
    () => label.locator('xpath=following-sibling::div').first(),
    () => label.locator("xpath=following::div[@contenteditable='true'][1]").first(),
    () => label.locator("xpath=ancestor::*[1]//div[@contenteditable='true'][1]").first(),
    () => label.locator("xpath=following::*[@contenteditable='true'][1]").first(),
  ];
  let lastError;
  for (const make of strategies) {
    throwIfAborted(signal);
    try {
      const locator = make();
      await locator.waitFor({ state: 'visible', timeout: 4000 });
      await locator.click({ force: true, timeout: 4000 });
      return locator;
    } catch (error) {
      if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
      if (isClosedError(error)) throw error;
      lastError = error;
    }
  }
  throw new DriverError(
    '未能定位快手发布页的「描述」编辑区，页面可能已改版。请查看失败截图后重试。',
    'FORM_NOT_FOUND',
    { detail: lastError?.message },
  );
}

async function fillKsMeta(page, task, { signal, progress }) {
  const editor = await findKsDescriptionEditor(page, { signal });
  await page.keyboard.press('Backspace');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.press('Delete');
  const caption = buildKuaishouCaption(task);
  if (caption) await page.keyboard.insertText(caption);
  await page.keyboard.press('Enter');
  for (const tag of task.tags.slice(0, 3)) {
    throwIfAborted(signal);
    await page.keyboard.insertText(`#${tag}`);
    await page.keyboard.press('Space');
    await pause(1500, signal);
  }
  await editor.click({ force: true }).catch(() => {});
  progress(undefined, undefined, '快手描述与话题已填写');
}

async function waitForKsUploadComplete(page, { config, signal, session, startedAt, progress }) {
  const deadline = startedAt + config.uploadTimeoutMs;
  let sawUploading = false;
  let quietSince = null;
  let lastNote = 0;
  let lastPercent = null;
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await ksLoginUiVisible(page)) {
      throw new DriverError('快手登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    if (await visibleText(page, /上传失败|上传出错|文件格式不支持|文件过大/)) {
      throw new DriverError('快手视频上传失败，请检查文件格式、大小或网络后重试。', 'UPLOAD_FAILED');
    }

    const uploading = await visibleText(page, /上传中/);
    if (uploading) {
      sawUploading = true;
      quietSince = null;
      if (Date.now() - lastNote > 10_000) {
        lastNote = Date.now();
        progress('uploading', '快手视频上传中，请保持浏览器窗口开启…');
      }
    } else if (sawUploading || Date.now() - startedAt > 5000) {
      if (quietSince === null) quietSince = Date.now();
      if (Date.now() - quietSince >= 2500) return;
    }
    await pause(config.pollIntervalMs, signal);
  }
  throw new DriverError(
    '等待快手视频上传完成超时。请检查网络、视频大小或查看浏览器中的快手页面提示。',
    'UPLOAD_TIMEOUT',
  );
}

async function clickKsConfirmModal(page, { signal } = {}) {
  const modal = page.locator('div.ant-modal-confirm-centered').filter({ visible: true }).first();
  if ((await modal.count().catch(() => 0)) === 0) return false;
  const primary = modal.locator('button.ant-btn-primary').filter({ visible: true }).first();
  if ((await primary.count().catch(() => 0)) === 0) {
    throw new DriverError('快手发布确认弹窗已显示，但未找到可点击的主按钮。', 'FORM_FILL_FAILED');
  }
  await primary.click({ timeout: 8000 });
  await pause(700, signal);
  return true;
}

async function findKsPublishButton(page) {
  if (!page || page.isClosed()) return null;
  try {
    const buttons = page.getByText('发布', { exact: true }).filter({ visible: true });
    const count = Math.min(await buttons.count().catch(() => 0), 6);
    for (let i = 0; i < count; i += 1) {
      const button = buttons.nth(i);
      if (await button.isEnabled().catch(() => true)) return button;
    }
  } catch {
    // retry next tick
  }
  return null;
}

async function submitKs(page, { config, signal, session, progress }) {
  let deadline = Date.now() + config.publishTimeoutMs;
  let clicked = false;
  let gateExtended = false;
  let lastGateNote = 0;
  let lastModalClick = 0;

  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (isKsPublishedUrl(page.url())) return page.url();
    if (await ksLoginUiVisible(page)) {
      throw new DriverError('快手登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }

    if (await detectVerificationGate(page)) {
      const now = Date.now();
      if (!gateExtended) {
        gateExtended = true;
        deadline = Math.max(deadline, now + config.verificationTimeoutMs);
        await page.bringToFront().catch(() => {});
        progress(
          'publishing',
          '快手要求完成额外安全验证，请在浏览器窗口中按提示操作…',
          '检测到快手安全验证，等待你在浏览器中完成（不会自动绕过）；已延长等待时间',
          'warn',
        );
        lastGateNote = now;
      } else if (now - lastGateNote > 20_000) {
        lastGateNote = now;
        progress('publishing', '正在等待你在浏览器窗口中完成快手安全验证…');
      }
      await pause(800, signal);
      continue;
    }

    if (Date.now() - lastModalClick > 1200 && (await clickKsConfirmModal(page, { signal }))) {
      lastModalClick = Date.now();
      continue;
    }
    if (!clicked) {
      const button = await findKsPublishButton(page);
      if (button) {
        try {
          await button.click({ timeout: 5000 });
          clicked = true;
        } catch (error) {
          if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
          if (isClosedError(error)) throw error;
          await pause(600, signal);
          continue;
        }
      }
    }
    await pause(500, signal);
  }

  if (isKsPublishedUrl(page.url())) return page.url();
  const feedback = await readFeedback(page);
  const suffix = feedback ? `快手页面提示：${shorten(feedback, 200)}` : '请打开浏览器查看快手的提示。';
  if (clicked) {
    throw new DriverError(
      `已点击快手“发布”，但在限定时间内没有检测到作品管理页跳转。${suffix}`,
      'PUBLISH_UNCONFIRMED',
    );
  }
  throw new DriverError(`未能提交快手发布：没有找到可点击的“发布”按钮。${suffix}`, 'PUBLISH_BUTTON_MISSING');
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
    progress('preparing', '正在启动浏览器…', '正在启动浏览器，准备发布快手视频');
    handle = await launchSession({ profileDir, config, signal, platformName: PLATFORM_NAME });
    const { page, session } = handle;
    if (!fs.existsSync(videoPath)) {
      throw new DriverError('找不到要发布的视频文件，可能已被移动或删除。', 'VIDEO_MISSING');
    }

    progress('preparing', '正在打开快手创作者服务平台…');
    await gotoPage(page, UPLOAD_URL, { config, signal, session, platformName: PLATFORM_NAME });
    await pause(2000, signal);
    ensureSessionOpen(session, signal);
    if (await ksLoginUiVisible(page)) {
      throw new DriverError('快手登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }

    const uploadButton = await waitForUploadButton(page, { config, signal, session });
    progress('uploading', '正在选择视频并开始上传…', '已找到上传入口，开始上传快手视频');
    let fileChooserWorked = false;
    try {
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser', { timeout: 10_000 }),
        uploadButton.click({ timeout: 5000 }),
      ]);
      await chooser.setFiles(videoPath);
      fileChooserWorked = true;
    } catch (error) {
      if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
      if (isClosedError(error)) throw error;
      const fallback = page.locator("input[type='file'][accept*='video']").first();
      if ((await fallback.count().catch(() => 0)) === 0) {
        throw new DriverError('未能打开快手文件选择器，也没有找到视频文件输入框。', 'UPLOAD_ENTRY_TIMEOUT', {
          detail: error?.message,
        });
      }
      await fallback.setInputFiles(videoPath);
    }
    if (!fileChooserWorked) progress(undefined, undefined, '使用页面文件输入框完成视频选择');
    const startedAt = Date.now();
    progress('uploading', '快手视频上传中，请保持浏览器窗口开启…');

    await pause(2000, signal);
    await closeKsGuideOverlays(page);
    await fillKsMeta(page, task, { signal, progress });
    await waitForKsUploadComplete(page, { config, signal, session, startedAt, progress });
    progress('editing', '快手视频上传完成，内容已就绪…', '快手描述和话题填写完成，视频上传完成');

    if (task.mode === 'confirm') {
      progress(
        'awaiting_confirm',
        '快手视频和文案已就绪。请在浏览器中检查，然后回到这里点击“确认发布”。',
        '内容已填好，等待你在控制台确认发布（也可以直接在快手浏览器中点击发布）',
      );
      const confirmation = await waitForUserConfirmation({
        config,
        signal,
        session,
        page,
        getTask,
        progress,
        isPublished: async (candidate) => isKsPublishedUrl(candidate.url()),
        platformName: PLATFORM_NAME,
      });
      if (confirmation.manual) return { resultUrl: confirmation.resultUrl, viaManual: true };
      progress('publishing', '已收到确认，正在提交快手发布…', '已收到你的确认，开始提交快手发布');
    } else {
      progress('publishing', '全自动模式：正在提交快手发布…', '全自动模式：开始提交快手发布');
    }

    const resultUrl = await submitKs(page, { config, signal, session, progress });
    progress(undefined, '快手发布成功，正在保存结果…', '检测到快手发布成功，正在保存结果');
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
