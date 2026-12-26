import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';

export const CREATOR_HOME_URL = 'https://creator.douyin.com/';
export const CREATOR_UPLOAD_URL = 'https://creator.douyin.com/creator-micro/content/upload';

export class DriverError extends Error {
  constructor(message, code = 'AUTOMATION_ERROR', { detail, cause } = {}) {
    super(message);
    this.name = 'DriverError';
    this.code = code;
    this.detail = detail;
    this.cause = cause;
  }
}

export function isAbortLike(error) {
  return error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
}

export function isClosedError(error) {
  const message = String(error?.message ?? '').toLowerCase();
  return (
    message.includes('target page, context or browser has been closed') ||
    message.includes('target closed') ||
    message.includes('browser has been closed') ||
    message.includes('context has been closed') ||
    message.includes('page has been closed')
  );
}

function abortError(reason) {
  if (isAbortLike(reason)) return reason;
  const error = new Error('操作已取消');
  error.name = 'AbortError';
  error.code = 'ABORT_ERR';
  return error;
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal.reason);
}

async function pause(ms, signal) {
  try {
    await sleep(ms, undefined, signal ? { signal } : undefined);
  } catch (error) {
    if (signal?.aborted) throw abortError(signal.reason);
    throw error;
  }
}

function shorten(value, max = 300) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

async function launchSession({ profileDir, config, signal }) {
  fs.mkdirSync(profileDir, { recursive: true });
  throwIfAborted(signal);

  let context;
  try {
    const options = {
      headless: config.headless,
      viewport: null,
      args: ['--start-maximized'],
      acceptDownloads: false,
    };
    if (config.browserChannel) options.channel = config.browserChannel;
    context = await chromium.launchPersistentContext(profileDir, options);
  } catch (error) {
    if (signal?.aborted) throw abortError(signal.reason);
    throw new DriverError(
      `无法启动浏览器（${config.browserChannel ?? 'Playwright Chromium'}）。请确认已安装对应浏览器，或在 .env 中修改 DOUFLOW_BROWSER_CHANNEL。`,
      'BROWSER_LAUNCH_FAILED',
      { detail: error?.message, cause: error },
    );
  }

  const session = { context, closed: false };
  context.on('close', () => {
    session.closed = true;
  });

  const onAbort = () => {
    void context.close().catch(() => {});
  };
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const page = context.pages()[0] ?? (await context.newPage());
    return {
      context,
      page,
      session,
      async close() {
        signal?.removeEventListener('abort', onAbort);
        try {
          await context.close();
        } catch {
          // The window may already have been closed by the user.
        }
      },
    };
  } catch (error) {
    signal?.removeEventListener('abort', onAbort);
    await context.close().catch(() => {});
    if (error instanceof DriverError) throw error;
    throw new DriverError('浏览器窗口初始化失败，请重试', 'BROWSER_LAUNCH_FAILED', {
      detail: error?.message,
      cause: error,
    });
  }
}

function ensureSessionOpen(session, signal) {
  throwIfAborted(signal);
  if (session.closed) {
    throw new DriverError('浏览器窗口已被关闭，任务中断。请保持窗口开启直到操作完成。', 'BROWSER_CLOSED');
  }
}

function isCreatorMicroUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'creator.douyin.com' && parsed.pathname.includes('/creator-micro');
  } catch {
    return false;
  }
}

function isManageUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname === 'creator.douyin.com' && parsed.pathname.includes('/creator-micro/content/manage');
  } catch {
    return false;
  }
}

async function hasVisibleLoginUi(page) {
  if (!page || page.isClosed()) return false;
  try {
    const marker = page
      .getByText('扫码登录', { exact: true })
      .or(page.getByText('手机号登录', { exact: true }))
      .or(page.getByText('二维码失效', { exact: true }))
      .or(page.getByRole('img', { name: '二维码' }));
    return await marker.first().isVisible().catch(() => false);
  } catch {
    return false;
  }
}

async function pageLooksLoggedIn(page) {
  if (!page || page.isClosed()) return false;
  if (!isCreatorMicroUrl(page.url())) return false;
  return !(await hasVisibleLoginUi(page));
}

async function hasAnyPageLoggedIn(context) {
  for (const page of context.pages()) {
    if (page.isClosed()) continue;
    if (await pageLooksLoggedIn(page)) return true;
  }
  return false;
}

async function gotoCreator(page, url, { config, signal, session } = {}) {
  ensureSessionOpen(session, signal);
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.navigationTimeoutMs });
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) {
      throw new DriverError('浏览器窗口已被关闭，任务中断。', 'BROWSER_CLOSED', { detail: error.message, cause: error });
    }
    const message = String(error?.message ?? '');
    if (error?.name === 'TimeoutError') {
      throw new DriverError('打开抖音创作者中心超时，请检查网络后重试。', 'NAVIGATION_TIMEOUT', {
        detail: error.message,
        cause: error,
      });
    }
    if (/net::ERR_|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION/i.test(message)) {
      throw new DriverError('无法访问抖音创作者中心，请检查本机网络或代理设置。', 'NETWORK_ERROR', {
        detail: error.message,
        cause: error,
      });
    }
    throw new DriverError('打开抖音创作者中心失败，请稍后重试。', 'NAVIGATION_FAILED', {
      detail: error.message,
      cause: error,
    });
  }
}

async function visibleText(page, regex) {
  if (!page || page.isClosed()) return false;
  try {
    return await page
      .getByText(regex)
      .filter({ visible: true })
      .first()
      .isVisible()
      .catch(() => false);
  } catch {
    return false;
  }
}

async function detectHumanGate(page) {
  if (!page || page.isClosed()) return false;
  if (await visibleText(page, /身份验证|安全验证|短信验证|请输入验证码|获取验证码|接收短信验证码|完成验证/)) {
    return true;
  }
  try {
    const input = page
      .locator('input[placeholder*="验证码"], input[placeholder*="短信"], input[type="tel"]')
      .filter({ visible: true })
      .first();
    return await input.isVisible().catch(() => false);
  } catch {
    return false;
  }
}

async function readFeedback(page) {
  if (!page || page.isClosed()) return '';
  const selectors = [
    '.semi-toast-content',
    '.semi-toast',
    '.semi-notification-notice-content',
    '.semi-modal-content',
    '[role="alert"]',
    '[class*="toast-container"]',
    '[class*="Toast"]',
  ];
  const chunks = [];
  for (const selector of selectors) {
    try {
      const locator = page.locator(selector).filter({ visible: true });
      const count = Math.min(await locator.count(), 4);
      for (let i = 0; i < count; i += 1) {
        const text = shorten(await locator.nth(i).innerText({ timeout: 800 }), 240);
        if (text && !chunks.includes(text)) chunks.push(text);
      }
    } catch {
      // The SPA may re-render while we are reading a toast; this is best-effort only.
    }
  }
  return chunks.join(' | ').slice(0, 700);
}

async function findUploadInput(page) {
  const candidates = [
    page.locator('input.upload-btn-input[type="file"]').first(),
    page.locator('input[type="file"][accept*="video"]').first(),
    page.locator('input[type="file"][accept*="mp4"]').first(),
    page.locator('div[class^="container"] input[type="file"]').first(),
    page.locator('input[type="file"]').first(),
  ];
  for (const candidate of candidates) {
    if ((await candidate.count().catch(() => 0)) > 0) return candidate;
  }
  return null;
}

async function waitForUploadInput(page, { config, signal, session, progress }) {
  const deadline = Date.now() + config.formTimeoutMs;
  let gateNoticed = false;
  let lastGateNote = 0;

  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) {
      throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    }
    if (await hasVisibleLoginUi(page)) {
      throw new DriverError('抖音登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }

    const input = await findUploadInput(page);
    if (input) return input;

    if (await detectHumanGate(page)) {
      if (!gateNoticed || Date.now() - lastGateNote > 30_000) {
        gateNoticed = true;
        lastGateNote = Date.now();
        progress(
          'uploading',
          '抖音要求完成身份或安全验证，请在弹出的浏览器窗口中按提示操作…',
          '检测到抖音要求身份/安全验证，正在等待你在浏览器中完成（不会自动绕过）',
          'warn',
        );
      }
    }
    await pause(config.pollIntervalMs, signal);
  }

  throw new DriverError(
    '等待抖音上传入口超时。可能是网络较慢、登录失效，或页面结构发生了变化。请打开浏览器查看后重试。',
    'UPLOAD_ENTRY_TIMEOUT',
  );
}

async function waitForTitleInput(page, { config, signal, session }) {
  const titleInput = page.locator('input[placeholder*="填写作品标题"]').first();
  const startedAt = Date.now();
  const deadline = startedAt + config.formTimeoutMs;

  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) {
      throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    }
    if (await hasVisibleLoginUi(page)) {
      throw new DriverError('抖音登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    if (await titleInput.isVisible().catch(() => false)) return titleInput;
    if (await visibleText(page, /上传失败|上传出错|文件格式不支持|文件过大/)) {
      const feedback = await readFeedback(page);
      throw new DriverError(
        `视频上传失败${feedback ? `：${shorten(feedback, 160)}` : '，请检查文件格式、大小或网络后重试。'}`,
        'UPLOAD_FAILED',
      );
    }
    await pause(config.pollIntervalMs, signal);
  }

  throw new DriverError(
    '等待发布表单出现超时。视频可能仍在处理，或页面结构发生了变化；请查看浏览器窗口后重试。',
    'FORM_TIMEOUT',
  );
}

async function fillTitleDescriptionTags(page, { title, description, tags, signal }) {
  const titleInput = page.locator('input[placeholder*="填写作品标题"]').first();
  await titleInput.fill(title);
  const gotTitle = await titleInput.inputValue();
  if (gotTitle !== title) {
    throw new DriverError('作品标题没有完整写入抖音表单，请重试。', 'FORM_FILL_FAILED', {
      detail: `expected=${title} actual=${gotTitle}`,
    });
  }

  const editor = page.locator('div.zone-container[contenteditable="true"]').first();
  await editor.waitFor({ state: 'visible', timeout: 30_000 });
  await editor.click();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.press('Backspace');

  if (description) await page.keyboard.insertText(description);
  for (const tag of tags) {
    throwIfAborted(signal);
    await page.keyboard.insertText(` #${tag}`);
    await pause(120, signal);
    await page.keyboard.press('Space');
    await pause(120, signal);
  }
  await page.keyboard.press('Escape');
  await pause(300, signal);
}

async function uploadLooksComplete(page) {
  if (!page || page.isClosed()) return false;
  try {
    const preferred = page
      .locator('[class^="long-card"] div:has-text("重新上传")')
      .filter({ visible: true })
      .first();
    if (await preferred.isVisible().catch(() => false)) return true;
    return await page
      .getByText('重新上传', { exact: false })
      .filter({ visible: true })
      .first()
      .isVisible()
      .catch(() => false);
  } catch {
    return false;
  }
}

async function readUploadPercent(page) {
  if (!page || page.isClosed()) return null;
  try {
    const locator = page.locator('.progress-div, [class*="progress-"]').filter({ visible: true });
    const count = Math.min(await locator.count(), 3);
    for (let i = 0; i < count; i += 1) {
      const text = await locator.nth(i).innerText({ timeout: 500 }).catch(() => '');
      const match = text.match(/(\d{1,3})\s*%/);
      if (match) {
        const value = Number(match[1]);
        if (value >= 0 && value <= 100) return value;
      }
    }
  } catch {
    // Progress is a nice-to-have; never fail the upload because of it.
  }
  return null;
}

async function waitForUploadComplete(page, { config, signal, session, startedAt, progress }) {
  const deadline = startedAt + config.uploadTimeoutMs;
  let lastNoteAt = 0;
  let lastPercent = null;

  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) {
      throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    }
    if (await uploadLooksComplete(page)) return;
    if (await visibleText(page, /上传失败|上传出错|文件格式不支持|文件过大/)) {
      const feedback = await readFeedback(page);
      throw new DriverError(
        `视频上传失败${feedback ? `：${shorten(feedback, 160)}` : '，请检查文件格式、大小或网络后重试。'}`,
        'UPLOAD_FAILED',
      );
    }
    if (await hasVisibleLoginUi(page)) {
      throw new DriverError('抖音登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }

    const percent = await readUploadPercent(page);
    const now = Date.now();
    if (percent !== null && (percent !== lastPercent || now - lastNoteAt > 8_000)) {
      lastPercent = percent;
      lastNoteAt = now;
      progress('uploading', `视频上传中 ${percent}%，请保持浏览器窗口开启…`);
    } else if (now - lastNoteAt > 15_000) {
      lastNoteAt = now;
      progress('uploading', '视频上传中，请保持浏览器窗口开启…');
    }
    await pause(config.pollIntervalMs, signal);
  }

  throw new DriverError(
    '等待视频上传完成超时。请检查网络是否稳定、视频文件是否过大，或查看浏览器中的抖音页面提示。',
    'UPLOAD_TIMEOUT',
  );
}

async function isPublishedPage(page) {
  if (!page || page.isClosed()) return false;
  return isManageUrl(page.url());
}

async function findEnabledPublishButton(page) {
  if (!page || page.isClosed()) return null;
  try {
    const buttons = page.getByRole('button', { name: '发布', exact: true }).filter({ visible: true });
    const count = Math.min(await buttons.count().catch(() => 0), 6);
    for (let i = 0; i < count; i += 1) {
      const button = buttons.nth(i);
      if (await button.isEnabled().catch(() => false)) return button;
    }
  } catch {
    // The button may be re-rendering; the caller retries on the next tick.
  }
  return null;
}

async function applyRecommendedCover(page, { signal }) {
  const recommend = page
    .locator('[class^="recommendCover-"], [class*="recommendCover"]')
    .filter({ visible: true })
    .first();
  if ((await recommend.count().catch(() => 0)) === 0) return false;
  try {
    await recommend.click({ timeout: 5_000 });
    await pause(900, signal);
    if (await visibleText(page, /是否确认应用此封面/)) {
      const confirm = page.getByRole('button', { name: '确定', exact: true }).filter({ visible: true }).first();
      if ((await confirm.count().catch(() => 0)) > 0) {
        await confirm.click({ timeout: 5_000 });
        await pause(900, signal);
      }
    }
    return true;
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) {
      throw new DriverError('浏览器窗口已被关闭，任务中断。', 'BROWSER_CLOSED', { detail: error.message, cause: error });
    }
    return false;
  }
}

async function submitPublication(page, { config, signal, session, progress }) {
  let deadline = Date.now() + config.publishTimeoutMs;
  let hasClicked = false;
  let coverAttempts = 0;
  let gateNoticed = false;
  let lastComment = 0;
  let gateExtended = false;

  // A security/SMS check can take much longer than the normal publish redirect.
  // Extend the deadline only once, and bring the window forward so the user can
  // see what Douyin is asking for in auto mode.
  const noteHumanGate = async () => {
    const now = Date.now();
    if (!gateExtended) {
      gateExtended = true;
      deadline = Math.max(deadline, now + config.verificationTimeoutMs);
      await page.bringToFront().catch(() => {});
      gateNoticed = true;
      lastComment = now;
      const minutes = Math.max(1, Math.round(config.verificationTimeoutMs / 60_000));
      progress(
        'publishing',
        `抖音要求完成安全或身份验证，请立即在浏览器窗口中按提示操作（最长等待 ${minutes} 分钟）…`,
        '抖音要求额外验证，等待你在浏览器中完成（不会自动绕过）；已延长验证等待时间',
        'warn',
      );
      return;
    }
    if (!gateNoticed || now - lastComment > 20_000) {
      gateNoticed = true;
      lastComment = now;
      progress('publishing', '正在等待你在浏览器窗口中完成安全或身份验证…');
    }
  };

  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) {
      throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    }
    if (await isPublishedPage(page)) return page.url();

    if (hasClicked) {
      // Do not click repeatedly while Douyin is processing a publish request.
      await pause(450, signal);
      if (await isPublishedPage(page)) return page.url();

      const feedback = await readFeedback(page);
      const isCoverPrompt = /封面/.test(feedback) && /(设置|选择|请先|后再发布)/.test(feedback);
      if (isCoverPrompt) {
        if (coverAttempts >= 2) {
          throw new DriverError(
            '抖音提示需要先设置封面，自动选择推荐封面没有成功。请在打开的浏览器中手动设置封面后再发布。',
            'COVER_REQUIRED',
          );
        }
        coverAttempts += 1;
        progress(
          'publishing',
          '抖音提示需要先设置封面，正在尝试使用推荐封面…',
          '检测到需要设置封面，尝试使用推荐封面',
        );
        const applied = await applyRecommendedCover(page, { signal });
        if (!applied) {
          throw new DriverError(
            '抖音要求先设置封面，但自动流程没有找到可用的推荐封面。请在浏览器中手动设置封面后重试。',
            'COVER_REQUIRED',
          );
        }
        hasClicked = false;
        continue;
      }

      if (await detectHumanGate(page)) await noteHumanGate();
      continue;
    }

    if (await detectHumanGate(page)) {
      await noteHumanGate();
      await pause(800, signal);
      continue;
    }

    const button = await findEnabledPublishButton(page);
    if (!button) {
      await pause(500, signal);
      continue;
    }

    let clicked = false;
    for (let attempt = 0; attempt < 3 && !clicked; attempt += 1) {
      try {
        await button.click({ timeout: 4_000 });
        clicked = true;
      } catch (error) {
        if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
        if (isClosedError(error)) {
          throw new DriverError('浏览器窗口已被关闭，任务中断。', 'BROWSER_CLOSED', {
            detail: error.message,
            cause: error,
          });
        }
        await pause(600, signal);
      }
    }
    if (clicked) hasClicked = true;
  }

  const gateStillVisible = await detectHumanGate(page).catch(() => false);
  const feedback = await readFeedback(page).catch(() => '');
  const suffix = feedback ? `抖音页面提示：${shorten(feedback, 240)}` : '请在浏览器中查看抖音页面的提示。';
  if (gateStillVisible) {
    throw new DriverError(
      `抖音仍要求完成安全或身份验证，等待已超时，尚未确认发布成功。${suffix}`,
      'VERIFICATION_TIMEOUT',
    );
  }
  if (hasClicked) {
    throw new DriverError(
      `已点击“发布”，但在限定时间内没有检测到发布成功。${suffix}`,
      'PUBLISH_UNCONFIRMED',
    );
  }
  throw new DriverError(`未能提交发布：没有找到可点击的“发布”按钮。${suffix}`, 'PUBLISH_BUTTON_MISSING');
}

// ───────────────────────────── public flows ─────────────────────────────

export async function loginWithBrowser({ config, profileDir, signal, onMessage = () => {} }) {
  let handle;
  try {
    onMessage('正在启动浏览器…');
    handle = await launchSession({ profileDir, config, signal });
    const { context, page, session } = handle;
    await gotoCreator(page, CREATOR_HOME_URL, { config, signal, session });
    await page.bringToFront().catch(() => {});
    onMessage('请在弹出的抖音登录窗口中扫码或使用手机号登录…');

    const deadline = Date.now() + config.loginTimeoutMs;
    let lastMessageAt = Date.now();
    while (Date.now() < deadline) {
      throwIfAborted(signal);
      if (session.closed || context.pages().length === 0) {
        throw new DriverError('登录窗口已关闭，未完成登录。', 'BROWSER_CLOSED');
      }
      if (await hasAnyPageLoggedIn(context)) {
        await pause(1_500, signal);
        onMessage('登录成功，正在保存登录状态…');
        return { ok: true };
      }
      if (Date.now() - lastMessageAt > 30_000) {
        lastMessageAt = Date.now();
        onMessage('仍在等待登录，请在浏览器窗口中完成扫码…');
      }
      await pause(config.pollIntervalMs, signal);
    }
    throw new DriverError(
      '等待登录超时（10 分钟）。请重新点击登录，并在打开的浏览器窗口中完成扫码。',
      'LOGIN_TIMEOUT',
    );
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) {
      throw new DriverError('登录窗口已关闭，未完成登录。', 'BROWSER_CLOSED', { detail: error.message, cause: error });
    }
    if (error instanceof DriverError) throw error;
    throw new DriverError('登录失败，请稍后重试。', 'LOGIN_FAILED', { detail: error?.message, cause: error });
  } finally {
    await handle?.close();
  }
}

export async function checkLoginWithBrowser({ config, profileDir, signal }) {
  let handle;
  try {
    handle = await launchSession({ profileDir, config, signal });
    const { page, context, session } = handle;
    await gotoCreator(page, CREATOR_UPLOAD_URL, { config, signal, session });

    const deadline = Date.now() + Math.min(config.navigationTimeoutMs, 25_000);
    while (Date.now() < deadline) {
      throwIfAborted(signal);
      ensureSessionOpen(session, signal);
      if (session.closed || context.pages().length === 0) {
        throw new DriverError('检查窗口已关闭，未完成检查。', 'BROWSER_CLOSED');
      }
      // The creator center may keep the /creator-micro URL while rendering a
      // logged-out landing shell for several seconds. Absence of the login
      // modal is therefore not proof of a session; require the upload input.
      for (const candidate of context.pages()) {
        if (await hasVisibleLoginUi(candidate)) return { loggedIn: false };
      }
      for (const candidate of context.pages()) {
        if (!(await pageLooksLoggedIn(candidate))) continue;
        if (await findUploadInput(candidate)) return { loggedIn: true };
      }
      await pause(config.pollIntervalMs, signal);
    }
    return { loggedIn: false, inconclusive: true };
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) {
      throw new DriverError('检查窗口已关闭，未完成检查。', 'BROWSER_CLOSED', { detail: error.message, cause: error });
    }
    if (error instanceof DriverError) throw error;
    throw new DriverError('检查登录状态失败，请稍后重试。', 'CHECK_FAILED', { detail: error?.message, cause: error });
  } finally {
    await handle?.close();
  }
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
    progress('preparing', '正在启动浏览器…', '正在启动浏览器，准备发布视频');
    handle = await launchSession({ profileDir, config, signal });
    const { context, page, session } = handle;

    if (!fs.existsSync(videoPath)) {
      throw new DriverError('找不到要发布的视频文件，可能已被移动或删除。', 'VIDEO_MISSING');
    }

    progress('preparing', '正在打开抖音创作者中心…');
    await gotoCreator(page, CREATOR_UPLOAD_URL, { config, signal, session });
    await pause(1_500, signal);
    ensureSessionOpen(session, signal);

    if ((await hasVisibleLoginUi(page)) || !isCreatorMicroUrl(page.url())) {
      throw new DriverError('抖音登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }

    const uploadInput = await waitForUploadInput(page, { config, signal, session, progress });
    progress('uploading', '正在选择视频文件并开始上传…', '已找到上传入口，开始上传视频');
    await uploadInput.setInputFiles(videoPath);
    const startedAt = Date.now();
    progress('uploading', '视频上传中，请保持浏览器窗口开启…');

    const titleInput = await waitForTitleInput(page, { config, signal, session });
    if (!(await titleInput.isVisible().catch(() => false))) {
      throw new DriverError('发布表单没有准备好，请重试。', 'FORM_TIMEOUT');
    }
    progress('uploading', '视频已进入处理阶段，正在填写标题、简介和话题…', '开始填写标题、简介和话题');
    await fillTitleDescriptionTags(page, {
      title: task.title,
      description: task.description,
      tags: task.tags,
      signal,
    });
    progress('uploading', '文案已填写，正在等待视频上传完成…');
    await waitForUploadComplete(page, { config, signal, session, startedAt, progress });
    progress('editing', '上传完成，正在做发布前检查…', '视频上传完成，内容已就绪');

    if (task.mode === 'confirm') {
      progress(
        'awaiting_confirm',
        '视频和文案已就绪。请在打开的浏览器中检查内容，然后回到这里点击“确认发布”。',
        '内容已填好，等待你在控制台确认发布（也可以直接在浏览器中点击发布）',
      );

      const confirmDeadline = Date.now() + config.confirmTimeoutMs;
      while (true) {
        ensureSessionOpen(session, signal);
        if (page.isClosed()) {
          throw new DriverError('浏览器页面已被关闭，视频尚未发布。', 'BROWSER_CLOSED');
        }
        if (await isPublishedPage(page)) {
          progress(undefined, '已在浏览器中检测到发布成功。', '已在浏览器中检测到发布成功');
          return { resultUrl: page.url(), viaManual: true };
        }

        const fresh = getTask();
        if (fresh?.status === 'publishing') break;
        if (fresh?.status === 'published') {
          return { resultUrl: fresh.resultUrl || page.url(), viaManual: true };
        }
        if (fresh?.status === 'canceled') throw abortError();
        if (Date.now() > confirmDeadline) {
          throw new DriverError(
            '等待确认超时（30 分钟）。浏览器窗口即将关闭，可以点击“重试”重新开始发布。',
            'CONFIRM_TIMEOUT',
          );
        }
        await pause(Math.min(config.pollIntervalMs, 800), signal);
      }
      progress('publishing', '已收到确认，正在提交发布…', '已收到你的确认，开始提交发布');
    } else {
      progress('publishing', '全自动模式：正在提交发布…', '全自动模式：开始提交发布');
    }

    const resultUrl = await submitPublication(page, { config, signal, session, progress });
    progress(undefined, '发布成功，正在保存结果…', '检测到发布成功，正在保存结果');
    // Let the creator-center page settle and persist updated cookies before closing.
    await sleep(1_500).catch(() => {});
    return { resultUrl, viaManual: false };
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) {
      throw abortError(signal?.reason ?? error);
    }
    if (isClosedError(error)) {
      flowError = new DriverError(
        '浏览器窗口已被关闭，任务中断。请保持浏览器窗口开启，直到发布完成。',
        'BROWSER_CLOSED',
        { detail: error.message, cause: error },
      );
    } else if (error instanceof DriverError) {
      flowError = error;
    } else {
      flowError = new DriverError('发布过程中出现未预期的问题，请重试。', 'UNEXPECTED_ERROR', {
        detail: error?.stack || String(error),
        cause: error,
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
        fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
        await handle.page.screenshot({ path: screenshotPath, fullPage: false, timeout: 4_000 });
      } catch {
        // A screenshot is diagnostic only and must never mask the original error.
      }
    }
    throw flowError;
  } finally {
    await handle?.close();
  }
}
