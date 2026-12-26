import path from 'node:path';
import {
  DriverError,
  abortError,
  ensureSessionOpen,
  gotoPage,
  isAbortLike,
  isClosedError,
  launchSession,
  normalizeUnexpectedError,
  pause,
  visibleText,
} from './platform-kit.js';

const PLATFORM_NAMES = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  kuaishou: '快手',
  wechat_channels: '微信视频号',
  wechat_official: '微信公众号',
};

function sessionExpired(platform) {
  return new DriverError(`${PLATFORM_NAMES[platform]}登录已失效，请到“账号管理”重新登录后再试。`, 'SESSION_EXPIRED');
}

function notify(onProgress, message) {
  try {
    onProgress?.({ message, log: message });
  } catch {
    // Progress is diagnostic only.
  }
}

function installNativeDialogHandler(page) {
  let count = 0;
  page.on('dialog', (dialog) => {
    count += 1;
    const type = dialog.type();
    const action = type === 'confirm' || type === 'alert' || type === 'prompt' ? dialog.accept() : dialog.dismiss();
    void action.catch(() => {});
  });
  return () => count;
}

/**
 * After clicking the platform's delete action, some platforms use a DOM modal,
 * some use a native confirm dialog. Find a visible confirmation button inside a
 * dialog container; never click the original card's delete action twice.
 */
async function clickDialogConfirm(page, { signal, timeout = 8000 } = {}) {
  const deadline = Date.now() + timeout;
  const containers = [
    '[role="dialog"]',
    '.semi-modal',
    '.semi-modal-content',
    '.d-modal',
    '.ant-modal',
    '.ant-modal-confirm',
    '.weui-desktop-dialog',
    '[class*="modal-confirm"]',
    '[class*="confirm-modal"]',
    '[class*="dialog-content"]',
    '[class*="modal-content"]',
  ];
  const confirmPattern = /^(确认删除(?:作品|笔记|文章)?|确定删除(?:作品|笔记|文章)?|删除(?:作品|笔记|文章)?|确认|确定|是)$/;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw abortError(signal.reason);
    for (const selector of containers) {
      const list = page.locator(selector);
      const count = Math.min(await list.count().catch(() => 0), 12);
      for (let index = 0; index < count; index += 1) {
        const dialog = list.nth(index);
        if (!(await dialog.isVisible().catch(() => false))) continue;
        const buttons = dialog.getByRole('button');
        const buttonCount = Math.min(await buttons.count().catch(() => 0), 20);
        for (let buttonIndex = buttonCount - 1; buttonIndex >= 0; buttonIndex -= 1) {
          const button = buttons.nth(buttonIndex);
          if (!(await button.isVisible().catch(() => false))) continue;
          if (!(await button.isEnabled().catch(() => false))) continue;
          const text = (await button.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
          if (!confirmPattern.test(text)) continue;
          await button.click({ timeout: 4000 });
          return true;
        }
      }
    }
    await pause(250, signal);
  }
  return false;
}

async function clickFirstVisible(locator, { timeout = 8000, signal } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw abortError(signal.reason);
    const count = Math.min(await locator.count().catch(() => 0), 12);
    for (let index = 0; index < count; index += 1) {
      const item = locator.nth(index);
      if (await item.isVisible().catch(() => false)) {
        await item.click({ timeout: 4000 });
        return true;
      }
    }
    await pause(250, signal);
  }
  return false;
}

async function withSession(platform, { config, profileDir, signal, onProgress }, work) {
  let handle;
  try {
    notify(onProgress, `正在打开${PLATFORM_NAMES[platform]}作品管理页…`);
    handle = await launchSession({ profileDir, config, signal, platformName: PLATFORM_NAMES[platform] });
    return await work(handle);
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) {
      throw new DriverError('撤销窗口已被关闭，撤销未完成。请重新检查作品后重试。', 'BROWSER_CLOSED', {
        detail: error?.message,
        cause: error,
      });
    }
    throw normalizeUnexpectedError(error, PLATFORM_NAMES[platform]);
  } finally {
    await handle?.close();
  }
}

async function withdrawDouyin({ config, profileDir, task, signal, onProgress }) {
  return withSession('douyin', { config, profileDir, signal, onProgress }, async ({ page, session }) => {
    installNativeDialogHandler(page);
    await gotoPage(page, 'https://creator.douyin.com/creator-micro/content/manage?enter_from=publish', {
      config,
      signal,
      session,
      platformName: PLATFORM_NAMES.douyin,
    });
    await pause(2500, signal);
    if (page.url().includes('/login') || (await visibleText(page, /扫码登录|手机号登录/))) {
      throw sessionExpired('douyin');
    }
    const article = page
      .locator('article')
      .filter({ hasText: task.title })
      .filter({ hasText: '播放' })
      .first();
    // The management page renders the work cards asynchronously; wait for the
    // card instead of assuming 2.5 seconds is always enough.
    await article.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
    if ((await article.count()) === 0) {
      throw new DriverError('没有在抖音作品管理页找到标题匹配的作品；可能已被删除或标题已被修改。', 'WORK_NOT_FOUND');
    }
    await article.hover();
    await pause(500, signal);
    const deleteAction = article.getByText('删除作品', { exact: true }).first();
    if ((await deleteAction.count()) === 0) {
      throw new DriverError('没有找到抖音作品的「删除作品」操作，请确认作品管理页版本或手动处理。', 'DELETE_ACTION_NOT_FOUND');
    }
    notify(onProgress, '已找到作品，点击“删除作品”并确认撤销…');
    await deleteAction.click({ timeout: 8000 });
    await clickDialogConfirm(page, { signal, timeout: 6000 });
    await article.waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
    if ((await article.count()) > 0 && (await article.isVisible().catch(() => false))) {
      throw new DriverError('已点击抖音“删除作品”，但未确认作品被移除；请到作品管理页核实。', 'WITHDRAW_UNCONFIRMED');
    }
    notify(onProgress, '抖音作品已从管理页移除。');
    return { resultUrl: page.url() };
  });
}

async function withdrawXiaohongshu({ config, profileDir, task, signal, onProgress }) {
  return withSession('xiaohongshu', { config, profileDir, signal, onProgress }, async ({ page, session }) => {
    installNativeDialogHandler(page);
    let deleteApi = null;
    page.on('response', async (response) => {
      if (!response.url().includes('/postgw/note/delete')) return;
      let data = null;
      try {
        data = await response.json();
      } catch {
        // Status alone is still useful if the response body was discarded.
      }
      deleteApi = {
        status: response.status(),
        ok: response.ok() && (data === null || data?.success === true || data?.code === 0),
        message: data?.msg ?? data?.message ?? '',
      };
    });
    await gotoPage(page, 'https://creator.xiaohongshu.com/new/note-manager', {
      config,
      signal,
      session,
      platformName: PLATFORM_NAMES.xiaohongshu,
    });
    await pause(3000, signal);
    if (page.url().includes('/login') || (await visibleText(page, /扫码登录|手机号登录/))) {
      throw sessionExpired('xiaohongshu');
    }
    const titleLoc = page.locator('.note-card__title').filter({ hasText: task.title }).first();
    await titleLoc.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
    if ((await titleLoc.count()) === 0) {
      throw new DriverError('没有在小红书笔记管理页找到标题匹配的笔记；可能已被删除或标题已被修改。', 'WORK_NOT_FOUND');
    }
    // Class names like note-card__title-group also contain "note-card"; use
    // the full .note-card container selected by its title, not the nearest
    // substring-matching ancestor. The delete action is a sibling of the
    // title group, so the previous nearest-ancestor lookup could never see it.
    const card = page.locator('.note-card').filter({
      has: page.locator('.note-card__title', { hasText: task.title }),
    }).first();
    await card.hover();
    await pause(500, signal);
    const deleteAction = card.locator('.note-card__action-btn--del').first();
    if ((await deleteAction.count()) === 0) {
      throw new DriverError('没有找到小红书笔记的删除操作，请确认笔记管理页版本或手动处理。', 'DELETE_ACTION_NOT_FOUND');
    }
    notify(onProgress, '已找到小红书笔记，点击删除并确认撤销…');
    await deleteAction.click({ force: true, timeout: 8000 });
    await clickDialogConfirm(page, { signal, timeout: 6000 });
    // A disappearing card can be an optimistic UI update. Wait for the actual
    // delete API success before treating the operation as complete.
    const deleteDeadline = Date.now() + 20_000;
    while (Date.now() < deleteDeadline && !deleteApi) await pause(250, signal);
    if (!deleteApi) {
      throw new DriverError('已点击删除并确认，但没有收到小红书删除结果；请到笔记管理页核实。', 'WITHDRAW_UNCONFIRMED');
    }
    if (!deleteApi.ok) {
      throw new DriverError(`小红书删除接口返回失败（HTTP ${deleteApi.status}）${deleteApi.message ? `：${deleteApi.message}` : ''}`, 'WITHDRAW_UNCONFIRMED');
    }
    await pause(700, signal);
    await card.waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
    if ((await titleLoc.count()) > 0 && (await titleLoc.isVisible().catch(() => false))) {
      throw new DriverError('已点击小红书笔记删除，但未确认笔记被移除；请到笔记管理页核实。', 'WITHDRAW_UNCONFIRMED');
    }
    // Re-open the note manager and confirm from a fresh list response that the
    // note did not come back after the optimistic UI update.
    const verifyResponse = page
      .waitForResponse((response) => response.url().includes('/api/galaxy/v2/creator/note/user/posted'), { timeout: 20_000 })
      .catch(() => null);
    await gotoPage(page, 'https://creator.xiaohongshu.com/new/note-manager', {
      config,
      signal,
      session,
      platformName: PLATFORM_NAMES.xiaohongshu,
    });
    const freshListResponse = await verifyResponse;
    if (freshListResponse) {
      let freshList = null;
      try {
        freshList = await freshListResponse.json();
      } catch {
        freshList = null;
      }
      const stillListed = (freshList?.data?.notes ?? []).some((note) =>
        String(note?.display_title ?? note?.title ?? '').includes(task.title),
      );
      if (stillListed) {
        throw new DriverError('小红书删除接口返回成功，但刷新后笔记仍在管理页；未移除任务记录。', 'WITHDRAW_UNCONFIRMED');
      }
    } else {
      await pause(1500, signal);
      if ((await page.locator('.note-card__title').filter({ hasText: task.title }).count()) > 0) {
        throw new DriverError('小红书删除接口返回成功，但重新打开笔记管理页仍能看到该笔记；未移除任务记录。', 'WITHDRAW_UNCONFIRMED');
      }
    }
    notify(onProgress, '小红书笔记已从管理页移除。');
    return { resultUrl: page.url() };
  });
}

/**
 * Best-effort row-based deletion for platforms whose management UI is less
 * stable or not yet calibrated against a real published item. It targets the
 * smallest ancestor row that contains both the title and a visible 删除 action.
 */
async function withdrawByRow(platform, { config, profileDir, task, signal, onProgress }, { url, frameMatch }) {
  return withSession(platform, { config, profileDir, signal, onProgress }, async ({ page, session }) => {
    installNativeDialogHandler(page);
    await gotoPage(page, url, { config, signal, session, platformName: PLATFORM_NAMES[platform] });
    await pause(3000, signal);
    if (page.url().includes('/login') || page.url().includes('passport.') || (await visibleText(page, /扫码登录|立即登录/))) {
      throw sessionExpired(platform);
    }
    const frames = page.frames().filter((frame) => !frameMatch || frame.url().includes(frameMatch));
    const titlePattern = task.title.trim();
    for (const frame of frames) {
      const titleLoc = frame.getByText(titlePattern, { exact: true }).first();
      if ((await titleLoc.count().catch(() => 0)) === 0) continue;
      await titleLoc.hover().catch(() => {});
      await pause(600, signal);
      const row = titleLoc
        .locator('xpath=ancestor::*[self::tr or self::li or self::article or contains(@class,"card") or contains(@class,"item")][.//*[contains(normalize-space(.),"删除")]][1]')
        .first();
      if ((await row.count().catch(() => 0)) > 0) {
        const deleteAction = row.getByText(/^(删除|删除作品|删除笔记|删除文章)$/).first();
        if ((await deleteAction.count().catch(() => 0)) > 0 && (await deleteAction.isVisible().catch(() => false))) {
          notify(onProgress, `已找到${PLATFORM_NAMES[platform]}作品，点击删除并确认撤销…`);
          await deleteAction.click({ timeout: 8000 });
          await clickDialogConfirm(frame, { signal, timeout: 6000 });
          await row.waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
          if ((await titleLoc.count().catch(() => 0)) > 0 && (await titleLoc.isVisible().catch(() => false))) {
            throw new DriverError('已点击删除，但未确认作品被移除；请到平台管理页核实。', 'WITHDRAW_UNCONFIRMED');
          }
          return { resultUrl: page.url() };
        }
      }
    }
    throw new DriverError(
      `没有在${PLATFORM_NAMES[platform]}管理页找到可删除的匹配作品；该平台撤销为实验性支持，请到平台管理页手动核实。`,
      'WORK_NOT_FOUND',
    );
  });
}

async function withdrawKuaishou(options) {
  return withdrawByRow('kuaishou', options, { url: 'https://cp.kuaishou.com/article/manage/video' });
}

async function withdrawWechatChannels(options) {
  return withdrawByRow('wechat_channels', options, {
    url: 'https://channels.weixin.qq.com/platform/post/list',
    frameMatch: '/micro/content/post/list',
  });
}

async function withdrawWechatOfficial({ config, profileDir, task, signal, onProgress }) {
  return withSession('wechat_official', { config, profileDir, signal, onProgress }, async ({ page, session }) => {
    installNativeDialogHandler(page);
    await gotoPage(page, 'https://mp.weixin.qq.com/', {
      config,
      signal,
      session,
      platformName: PLATFORM_NAMES.wechat_official,
    });
    await pause(2500, signal);
    let url;
    try {
      url = new URL(page.url());
    } catch {
      throw sessionExpired('wechat_official');
    }
    if (url.hostname !== 'mp.weixin.qq.com' || url.pathname !== '/cgi-bin/home') throw sessionExpired('wechat_official');
    const token = url.searchParams.get('token') ?? '';
    if (!/^\d{5,15}$/.test(token)) throw sessionExpired('wechat_official');
    await gotoPage(
      page,
      `https://mp.weixin.qq.com/cgi-bin/appmsgpublish?sub=list&begin=0&count=10&token=${encodeURIComponent(token)}&lang=zh_CN`,
      { config, signal, session, platformName: PLATFORM_NAMES.wechat_official },
    );
    await pause(3000, signal);
    if (page.url().includes('login')) throw sessionExpired('wechat_official');
    const titleLoc = page.getByText(task.title.trim(), { exact: true }).first();
    if ((await titleLoc.count().catch(() => 0)) === 0) {
      throw new DriverError('没有在公众号“发表记录”中找到标题匹配的文章；可能已被删除或标题已被修改。', 'WORK_NOT_FOUND');
    }
    await titleLoc.hover().catch(() => {});
    await pause(500, signal);
    const row = titleLoc
      .locator('xpath=ancestor::*[self::tr or self::li or contains(@class,"item") or contains(@class,"row") or contains(@class,"card")][.//*[contains(normalize-space(.),"删除")]][1]')
      .first();
    const deleteAction = (await row.count().catch(() => 0))
      ? row.getByText(/^删除(?:文章)?$/).first()
      : page.getByText(/^删除(?:文章)?$/).filter({ visible: true }).first();
    if ((await deleteAction.count().catch(() => 0)) === 0) {
      throw new DriverError('没有找到公众号文章的删除操作；该平台撤销为实验性支持，请到发表记录中手动处理。', 'DELETE_ACTION_NOT_FOUND');
    }
    notify(onProgress, '已找到公众号文章，点击删除并确认撤销…');
    await deleteAction.click({ timeout: 8000 });
    await clickDialogConfirm(page, { signal, timeout: 6000 });
    await titleLoc.waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
    if ((await titleLoc.count().catch(() => 0)) > 0 && (await titleLoc.isVisible().catch(() => false))) {
      throw new DriverError('已点击公众号文章删除，但未确认文章被移除；请到发表记录中核实。', 'WITHDRAW_UNCONFIRMED');
    }
    return { resultUrl: page.url() };
  });
}

export const WITHDRAW_DRIVERS = Object.freeze({
  douyin: withdrawDouyin,
  xiaohongshu: withdrawXiaohongshu,
  kuaishou: withdrawKuaishou,
  wechat_channels: withdrawWechatChannels,
  wechat_official: withdrawWechatOfficial,
});
