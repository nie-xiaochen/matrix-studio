import fs from 'node:fs';
import path from 'node:path';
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
  visibleText,
  waitForUserConfirmation,
} from './platform-kit.js';

const PLATFORM_NAME = '微信公众号';
const HOME_URL = 'https://mp.weixin.qq.com/';
const TITLE_SELECTOR = '.title-editor__input .ProseMirror, #title-editor .ProseMirror, .title-editor__input';
const BODY_SELECTOR = '#ueditor_0 .ProseMirror, .ProseMirror[contenteditable="true"]';

function tokenFromHomeUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'mp.weixin.qq.com' || parsed.pathname !== '/cgi-bin/home') return null;
    const token = parsed.searchParams.get('token') ?? '';
    return /^\d{5,15}$/.test(token) ? token : null;
  } catch {
    return null;
  }
}

function isWechatLoginPath(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'mp.weixin.qq.com') return false;
    const path = parsed.pathname.toLowerCase();
    return path === '/' || path === '' || path.includes('login') || path.includes('scanlogin');
  } catch {
    return false;
  }
}

function buildArticleUrl(token) {
  return (
    'https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1' +
    `&type=77&createType=0&token=${encodeURIComponent(token)}&lang=zh_CN`
  );
}

export async function loginWithBrowser({ config, profileDir, signal, onMessage = () => {} }) {
  return runLoginFlow({
    config,
    profileDir,
    signal,
    onMessage,
    platformName: PLATFORM_NAME,
    startUrl: HOME_URL,
    isLoggedIn: async (page) => Boolean(tokenFromHomeUrl(page.url())),
    prompt: '请在弹出的浏览器窗口中使用公众号管理员微信扫码登录微信公众平台后台…',
  });
}

export async function checkLoginWithBrowser({ config, profileDir, signal }) {
  const startedAt = Date.now();
  return probeLogin({
    config,
    profileDir,
    signal,
    platformName: PLATFORM_NAME,
    startUrl: HOME_URL,
    probe: async (context) => {
      for (const page of context.pages()) {
        if (!page.isClosed() && tokenFromHomeUrl(page.url())) return 'loggedIn';
      }
      for (const page of context.pages()) {
        if (page.isClosed()) continue;
        let path = '';
        try {
          path = new URL(page.url()).pathname.toLowerCase();
        } catch {
          continue;
        }
        if (path.includes('login') || path.includes('scanlogin')) return 'login';
      }
      // The root URL is also the login landing page, but it can be the initial
      // URL of a logged-in session while redirecting to /cgi-bin/home. Give the
      // redirect a few seconds before classifying the session as logged out.
      if (Date.now() - startedAt > 3_000) {
        for (const page of context.pages()) {
          if (!page.isClosed() && isWechatLoginPath(page.url())) return 'login';
        }
      }
      return null;
    },
  });
}

async function waitForHomeToken(page, { config, signal, session }) {
  const startedAt = Date.now();
  const deadline = startedAt + Math.min(config.navigationTimeoutMs, 30_000);
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    const token = tokenFromHomeUrl(page.url());
    if (token) return token;
    if (isWechatLoginPath(page.url()) && Date.now() - startedAt > 3_000) {
      throw new DriverError('微信公众号登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }
    await pause(500, signal);
  }
  throw new DriverError('打开微信公众号后台后未能获取会话 token，请重新登录后再试。', 'SESSION_EXPIRED');
}

async function fillWechatOfficialArticle(page, task, { context, signal }) {
  const title = page.locator(TITLE_SELECTOR).first();
  await title.waitFor({ state: 'visible', timeout: 30_000 });
  await title.click();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.press('Delete');
  await title.fill(task.title);
  await pause(400, signal);
  const actualTitle = ((await title.innerText().catch(() => '')) || (await title.inputValue().catch(() => ''))).trim();
  if (actualTitle !== task.title.trim()) {
    throw new DriverError('微信公众号文章标题没有完整写入编辑器，请重试。', 'FORM_FILL_FAILED', {
      detail: `expected=${task.title} actual=${actualTitle}`,
    });
  }

  const body = page.locator(BODY_SELECTOR).first();
  await body.waitFor({ state: 'visible', timeout: 30_000 });
  await body.click();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.press('Delete');
  // Plain-text paste lets ProseMirror build paragraphs from line breaks. If the
  // clipboard permission is unavailable, fall back to direct text insertion.
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'https://mp.weixin.qq.com',
    });
    await page.evaluate(async (text) => navigator.clipboard.writeText(text), task.description);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V');
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    await page.keyboard.insertText(task.description);
  }
  await pause(700, signal);
  const bodyText = await body.innerText().catch(() => '');
  const firstLine = (task.description.split(/\r?\n/).find((line) => line.trim()) ?? '').trim().slice(0, 12);
  if (firstLine && !bodyText.includes(firstLine)) {
    throw new DriverError('微信公众号文章正文没有完整写入编辑器，请重试。', 'FORM_FILL_FAILED', {
      detail: `正文首段未找到：${firstLine}`,
    });
  }
}

async function uploadWechatOfficialCover(page, coverPath, { signal }) {
  try {
    const coverName = path.basename(coverPath);
    const coverBox = page.locator('.appmsg_cover, .cover, [class*="cover_area"]').first();
    await coverBox.waitFor({ state: 'visible', timeout: 30_000 });
    await coverBox.click({ position: { x: 20, y: 20 } });
    const choose = page.getByText('从图片库选择', { exact: true }).first();
    await choose.waitFor({ state: 'visible', timeout: 20_000 });
    await choose.click();
    const fileInput = page.locator('.js_upload_btn_container input[type="file"]').first();
    await fileInput.waitFor({ state: 'attached', timeout: 20_000 });
    await fileInput.setInputFiles(coverPath);
    await page.getByText(coverName, { exact: false }).first().waitFor({ state: 'visible', timeout: 30_000 });
    const confirm = page.getByRole('button', { name: '确定', exact: true }).last();
    await confirm.click();
    const cropConfirm = page.getByRole('button', { name: '确认', exact: true }).last();
    if ((await cropConfirm.count()) > 0 && (await cropConfirm.isVisible().catch(() => false))) {
      await cropConfirm.click().catch(() => {});
    }
    await pause(500, signal);
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) throw error;
    throw new DriverError('上传微信公众号封面失败，请打开浏览器查看图片库弹窗后重试。', 'COVER_UPLOAD_FAILED', {
      detail: error?.message,
      cause: error,
    });
  }
}

async function findEnabledPublishButton(page) {
  if (!page || page.isClosed()) return null;
  try {
    const buttons = page.getByRole('button', { name: '发表', exact: true });
    const count = await buttons.count();
    for (let index = count - 1; index >= 0; index -= 1) {
      const button = buttons.nth(index);
      if (!(await button.isVisible().catch(() => false))) continue;
      if (!(await button.isEnabled().catch(() => false))) continue;
      return button;
    }
  } catch {
    // Retry on the next tick.
  }
  return null;
}

async function waitForEnabledPublishButton(page, { config, signal, session }) {
  const deadline = Date.now() + config.uploadTimeoutMs;
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    const button = await findEnabledPublishButton(page);
    if (button) return button;
    await pause(config.pollIntervalMs, signal);
  }
  throw new DriverError('等待微信公众号“发表”按钮可用超时，请检查正文、封面或浏览器页面提示。', 'FORM_TIMEOUT');
}

async function isWechatOfficialPublishedPage(page) {
  if (!page || page.isClosed()) return false;
  let parsed;
  try {
    parsed = new URL(page.url());
  } catch {
    return false;
  }
  if (parsed.hostname !== 'mp.weixin.qq.com') return false;
  if (await visibleText(page, /发表方式|群发通知|继续发表|管理员.*验证|扫码.*验证/)) return false;
  // Prefer an explicit success message over generic navigation labels such as
  // "已发表" (which may be present in the backend sidebar even while editing).
  if (await visibleText(page, /发表成功|文章已发表|群发成功|已完成发表/)) return true;
  const path = parsed.pathname;
  const isEditing = path.startsWith('/cgi-bin/appmsg') && parsed.searchParams.get('action') === 'edit';
  if (isEditing) return false;
  return path.startsWith('/cgi-bin/home') || path.startsWith('/cgi-bin/appmsg');
}

async function clickVisibleButton(page, pattern, { last = false } = {}) {
  const buttons = page.getByRole('button', { name: pattern });
  const count = await buttons.count().catch(() => 0);
  const indexes = Array.from({ length: count }, (_, index) => index);
  if (last) indexes.reverse();
  for (const index of indexes) {
    const button = buttons.nth(index);
    if (await button.isVisible().catch(() => false) && (await button.isEnabled().catch(() => false))) {
      await button.click({ timeout: 3000 });
      return true;
    }
  }
  return false;
}

async function submitWechatOfficial(page, { config, signal, session, progress }) {
  let deadline = Date.now() + config.publishTimeoutMs;
  let clicked = false;
  let gateExtended = false;
  let lastDialogClickAt = 0;
  while (Date.now() < deadline) {
    ensureSessionOpen(session, signal);
    if (page.isClosed()) throw new DriverError('浏览器页面已被关闭，任务中断。', 'BROWSER_CLOSED');
    if (await isWechatOfficialPublishedPage(page)) return page.url();

    if ((await detectVerificationGate(page)) || (await visibleText(page, /管理员.*扫码|扫码.*验证/))) {
      if (!gateExtended) {
        gateExtended = true;
        deadline = Math.max(deadline, Date.now() + config.verificationTimeoutMs);
        await page.bringToFront().catch(() => {});
        progress(
          'publishing',
          '微信公众号需要管理员扫码或安全验证，请在浏览器窗口中完成…',
          '检测到微信公众号管理员扫码/安全验证，等待你在浏览器中完成（不会自动绕过）；已延长等待时间',
          'warn',
        );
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
          progress('publishing', '已点击微信公众号“发表”，正在处理后续确认…', '已点击微信公众号“发表”');
        } catch (error) {
          if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
          if (isClosedError(error)) throw error;
        }
      }
      await pause(700, signal);
      continue;
    }

    // The official-account editor may show a declaration dialog, a "发表方式"
    // dialog and a second "继续发表" confirmation. We never claim originality.
    if (Date.now() - lastDialogClickAt > 1200) {
      try {
        if (await visibleText(page, /创作来源声明|声明原创|无需声明/)) {
          if (await clickVisibleButton(page, /无需声明|不声明/)) {
            lastDialogClickAt = Date.now();
            progress('publishing', '已选择不声明原创，继续处理发表确认…');
            await pause(500, signal);
            continue;
          }
        }
        if (await visibleText(page, /发表方式|群发通知/)) {
          if (await clickVisibleButton(page, '发表', { last: true })) {
            lastDialogClickAt = Date.now();
            progress('publishing', '已确认微信公众号发表方式（按页面默认群发通知设置）…');
            await pause(500, signal);
            continue;
          }
        }
        if (await visibleText(page, /继续发表/)) {
          if (await clickVisibleButton(page, /继续发表/)) {
            lastDialogClickAt = Date.now();
            progress('publishing', '已确认继续发表微信公众号文章…');
            await pause(500, signal);
            continue;
          }
        }
      } catch (error) {
        if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
        if (isClosedError(error)) throw error;
        // Dialog DOMs change often; continue polling rather than clicking twice.
      }
    }
    await pause(700, signal);
  }

  if (await isWechatOfficialPublishedPage(page)) return page.url();
  throw new DriverError(
    clicked
      ? '已点击微信公众号“发表”，但在限定时间内没有确认发表成功。请打开浏览器查看是否需要管理员扫码验证或处理弹窗，再在任务页重试/核对。'
      : '未能提交微信公众号文章：没有找到可点击的“发表”按钮，请打开浏览器查看页面提示。',
    clicked ? 'PUBLISH_UNCONFIRMED' : 'PUBLISH_BUTTON_MISSING',
  );
}

export async function publishArticle({
  config,
  task,
  coverPath,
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
    progress('preparing', '正在启动浏览器…', '正在启动浏览器，准备发布微信公众号文章');
    handle = await launchSession({ profileDir, config, signal, platformName: PLATFORM_NAME });
    const { page, context, session } = handle;
    if (!coverPath || !fs.existsSync(coverPath)) {
      throw new DriverError('找不到微信公众号封面图，可能已被移动或删除。', 'IMAGES_MISSING');
    }

    progress('preparing', '正在打开微信公众号后台…');
    await gotoPage(page, HOME_URL, { config, signal, session, platformName: PLATFORM_NAME });
    await pause(1200, signal);
    if (isWechatLoginPath(page.url()) && !tokenFromHomeUrl(page.url())) {
      await pause(1800, signal);
    }
    const token = await waitForHomeToken(page, { config, signal, session });

    progress('preparing', '正在打开发公众号文章编辑器…');
    await gotoPage(page, buildArticleUrl(token), { config, signal, session, platformName: PLATFORM_NAME });
    await pause(800, signal);
    ensureSessionOpen(session, signal);
    if (isWechatLoginPath(page.url())) {
      throw new DriverError('微信公众号登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED');
    }

    progress('uploading', '正在填写公众号文章标题与正文…', '正在填写微信公众号标题与正文');
    await fillWechatOfficialArticle(page, task, { context, signal });
    progress('uploading', '文章正文已填写，正在上传封面…', '文章标题与正文填写完成，开始上传封面');
    await uploadWechatOfficialCover(page, coverPath, { signal });
    progress('editing', '封面已上传，正在等待文章就绪…', '微信公众号封面上传完成，等待“发表”按钮可用');
    await waitForEnabledPublishButton(page, { config, signal, session });
    progress('editing', '微信公众号文章已填好，正在做发布前检查…', '微信公众号标题、正文、封面已就绪');

    if (task.mode === 'confirm') {
      progress(
        'awaiting_confirm',
        '微信公众号文章已填好。请在浏览器中检查，然后回到这里点击“确认发布”。',
        '公众号文章已填好，等待你在控制台确认发布（也可直接在浏览器中发表）',
      );
      const confirmation = await waitForUserConfirmation({
        config,
        signal,
        session,
        page,
        getTask,
        progress,
        isPublished: isWechatOfficialPublishedPage,
        platformName: PLATFORM_NAME,
      });
      if (confirmation.manual) return { resultUrl: confirmation.resultUrl, viaManual: true };
      progress('publishing', '已收到确认，正在发表微信公众号文章…', '已收到你的确认，开始发表微信公众号文章');
    } else {
      progress('publishing', '全自动模式：正在发表微信公众号文章…', '全自动模式：开始发表微信公众号文章');
    }

    const resultUrl = await submitWechatOfficial(page, { config, signal, session, progress });
    progress(undefined, '微信公众号文章发表成功，正在保存结果…', '已检测到微信公众号文章发表成功，正在保存结果');
    await sleep(1200).catch(() => {});
    return { resultUrl, viaManual: false };
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    flowError = normalizeUnexpectedError(error, PLATFORM_NAME);
    if (flowError.code === 'SESSION_EXPIRED') {
      flowError = new DriverError('微信公众号登录已失效，请到“账号管理”重新登录后再试。', 'SESSION_EXPIRED', {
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
