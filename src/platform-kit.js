import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';

/**
 * Shared plumbing for the multi-platform browser drivers. The original Douyin
 * driver keeps its own validated helpers; new platforms share this module.
 */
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

export function abortError(reason) {
  if (isAbortLike(reason)) return reason;
  const error = new Error('操作已取消');
  error.name = 'AbortError';
  error.code = 'ABORT_ERR';
  return error;
}

export function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal.reason);
}

export async function pause(ms, signal) {
  try {
    await sleep(ms, undefined, signal ? { signal } : undefined);
  } catch (error) {
    if (signal?.aborted) throw abortError(signal.reason);
    throw error;
  }
}

export function shorten(value, max = 300) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export async function launchSession({ profileDir, config, signal, platformName = '平台' }) {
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
          // The user may already have closed the window.
        }
      },
    };
  } catch (error) {
    signal?.removeEventListener('abort', onAbort);
    await context.close().catch(() => {});
    throw new DriverError(`启动${platformName}浏览器失败，请重试。`, 'BROWSER_LAUNCH_FAILED', {
      detail: error?.message,
      cause: error,
    });
  }
}

export function ensureSessionOpen(session, signal) {
  throwIfAborted(signal);
  if (session.closed) {
    throw new DriverError('浏览器窗口已被关闭，任务中断。请保持窗口开启直到操作完成。', 'BROWSER_CLOSED');
  }
}

export async function gotoPage(page, url, { config, signal, session, platformName = '平台' } = {}) {
  ensureSessionOpen(session, signal);
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.navigationTimeoutMs });
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) {
      throw new DriverError('浏览器窗口已被关闭，任务中断。', 'BROWSER_CLOSED', { detail: error.message, cause: error });
    }
    if (error?.name === 'TimeoutError') {
      throw new DriverError(`打开${platformName}创作者中心超时，请检查网络后重试。`, 'NAVIGATION_TIMEOUT', {
        detail: error.message,
        cause: error,
      });
    }
    if (/net::ERR_|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION/i.test(String(error?.message ?? ''))) {
      throw new DriverError(`无法访问${platformName}创作者中心，请检查本机网络或代理设置。`, 'NETWORK_ERROR', {
        detail: error.message,
        cause: error,
      });
    }
    throw new DriverError(`打开${platformName}创作者中心失败，请稍后重试。`, 'NAVIGATION_FAILED', {
      detail: error.message,
      cause: error,
    });
  }
}

export async function visibleText(page, regex) {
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

export async function detectVerificationGate(page) {
  if (!page || page.isClosed()) return false;
  return visibleText(page, /安全验证|身份验证|短信验证|请输入验证码|获取验证码|扫码验证/);
}

/**
 * Shared scan-login loop: open the platform login URL, wait for the user to
 * finish in the visible browser, and treat a navigation/authenticated probe as
 * success. Platform-specific predicates live in each driver.
 */
export async function runLoginFlow({
  config,
  profileDir,
  signal,
  onMessage = () => {},
  platformName,
  startUrl,
  isLoggedIn,
  prompt,
}) {
  let handle;
  try {
    onMessage('正在启动浏览器…');
    handle = await launchSession({ profileDir, config, signal, platformName });
    const { context, page, session } = handle;
    await gotoPage(page, startUrl, { config, signal, session, platformName });
    await page.bringToFront().catch(() => {});
    onMessage(prompt || `请在弹出的浏览器窗口中登录${platformName}（扫码或按页面提示完成）…`);

    const deadline = Date.now() + config.loginTimeoutMs;
    let lastMessageAt = Date.now();
    while (Date.now() < deadline) {
      throwIfAborted(signal);
      if (session.closed || context.pages().length === 0) {
        throw new DriverError('登录窗口已关闭，未完成登录。', 'BROWSER_CLOSED');
      }
      for (const candidate of context.pages()) {
        if (await isLoggedIn(candidate)) {
          await pause(1500, signal);
          onMessage('登录成功，正在保存登录状态…');
          return { ok: true };
        }
      }
      if (Date.now() - lastMessageAt > 30_000) {
        lastMessageAt = Date.now();
        onMessage(`仍在等待${platformName}登录，请在浏览器窗口中完成扫码或确认…`);
      }
      await pause(config.pollIntervalMs, signal);
    }
    throw new DriverError(
      `等待${platformName}登录超时（10 分钟）。请重新点击登录，并在浏览器窗口中完成扫码或确认。`,
      'LOGIN_TIMEOUT',
    );
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) {
      throw new DriverError('登录窗口已关闭，未完成登录。', 'BROWSER_CLOSED', { detail: error.message, cause: error });
    }
    if (error instanceof DriverError) throw error;
    throw new DriverError(`${platformName}登录失败，请稍后重试。`, 'LOGIN_FAILED', { detail: error?.message, cause: error });
  } finally {
    await handle?.close();
  }
}

/**
 * Shared login-state probe. `probe(context)` returns 'loggedIn', 'login' or
 * undefined/null when the page is still loading / inconclusive.
 */
export async function probeLogin({
  config,
  profileDir,
  signal,
  platformName,
  startUrl,
  probe,
  timeoutMs,
}) {
  let handle;
  try {
    handle = await launchSession({ profileDir, config, signal, platformName });
    const { page, context, session } = handle;
    await gotoPage(page, startUrl, { config, signal, session, platformName });
    const deadline = Date.now() + Math.min(timeoutMs ?? config.navigationTimeoutMs, 25_000);
    while (Date.now() < deadline) {
      throwIfAborted(signal);
      ensureSessionOpen(session, signal);
      if (session.closed || context.pages().length === 0) {
        throw new DriverError('检查窗口已关闭，未完成检查。', 'BROWSER_CLOSED');
      }
      const state = await probe(context);
      if (state === 'loggedIn') return { loggedIn: true };
      if (state === 'login') return { loggedIn: false };
      await pause(config.pollIntervalMs, signal);
    }
    return { loggedIn: false, inconclusive: true };
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) {
      throw new DriverError('检查窗口已关闭，未完成检查。', 'BROWSER_CLOSED', { detail: error.message, cause: error });
    }
    if (error instanceof DriverError) throw error;
    throw new DriverError(`检查${platformName}登录状态失败，请稍后重试。`, 'CHECK_FAILED', {
      detail: error?.message,
      cause: error,
    });
  } finally {
    await handle?.close();
  }
}

export async function waitForUserConfirmation({
  config,
  signal,
  session,
  page,
  getTask,
  progress,
  isPublished,
  platformName,
}) {
  const deadline = Date.now() + config.confirmTimeoutMs;
  while (true) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) {
      throw new DriverError('浏览器页面已被关闭，视频尚未发布。', 'BROWSER_CLOSED');
    }
    if (await isPublished(page)) {
      progress(undefined, `已在${platformName}浏览器中检测到发布成功。`, '已在浏览器中检测到发布成功');
      return { manual: true, resultUrl: page.url() };
    }
    const fresh = getTask();
    if (fresh?.status === 'publishing') return { manual: false };
    if (fresh?.status === 'published') {
      return { manual: true, resultUrl: fresh.resultUrl || page.url() };
    }
    if (fresh?.status === 'canceled') throw abortError();
    if (Date.now() > deadline) {
      throw new DriverError(
        '等待确认超时（30 分钟）。浏览器窗口即将关闭，可以点击“重试”重新开始发布。',
        'CONFIRM_TIMEOUT',
      );
    }
    await pause(Math.min(config.pollIntervalMs, 800), signal);
  }
}

export function normalizeUnexpectedError(error, platformName) {
  if (isAbortLike(error)) return abortError(error);
  if (isClosedError(error)) {
    return new DriverError('浏览器窗口已被关闭，任务中断。请保持窗口开启直到发布完成。', 'BROWSER_CLOSED', {
      detail: error.message,
      cause: error,
    });
  }
  if (error instanceof DriverError) return error;
  return new DriverError(`${platformName}发布过程中出现未预期的问题，请重试。`, 'UNEXPECTED_ERROR', {
    detail: error?.stack || String(error),
    cause: error,
  });
}
