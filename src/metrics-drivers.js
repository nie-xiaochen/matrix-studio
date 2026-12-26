import {
  DriverError,
  abortError,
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

function metricInteger(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;
  const text = String(value).trim().replace(/,/g, '');
  if (!text) return null;
  const match = text.match(/^(\d+(?:\.\d+)?)\s*(万|w|亿)?$/i);
  if (match) {
    const base = Number(match[1]);
    const multiplier = match[2] === '亿' ? 100_000_000 : match[2] ? 10_000 : 1;
    return Number.isFinite(base) ? Math.max(0, Math.round(base * multiplier)) : null;
  }
  const number = Number(text);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : null;
}

function firstNumber(object, keys) {
  for (const key of keys) {
    const value = metricInteger(object?.[key]);
    if (value !== null) return value;
  }
  return null;
}

function firstText(object, keys) {
  for (const key of keys) {
    const value = object?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function epochToIso(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return null;
  const date = new Date(number > 10_000_000_000 ? number : number * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function chinaTimeToIso(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' || /^\d{10,13}$/.test(String(value).trim())) return epochToIso(value);
  const text = String(value).trim();
  const local = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (local) {
    const iso = `${local[1]}-${local[2]}-${local[3]}T${local[4]}:${local[5]}:${local[6] ?? '00'}+08:00`;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeUrl(value) {
  const text = firstText({ value: typeof value === 'string' ? value : '' }, ['value']);
  return text ? text.replace(/&amp;/g, '&') : null;
}

function makePost({
  postKey,
  title,
  url = null,
  publishedAt = null,
  contentType = 'video',
  likes = null,
  comments = null,
  favorites = null,
  shares = null,
  plays = null,
  extra = {},
}) {
  return {
    postKey: String(postKey ?? ''),
    title: String(title ?? '').replace(/\s+/g, ' ').trim() || '（无标题）',
    url: normalizeUrl(url),
    publishedAt: publishedAt ?? null,
    contentType: contentType ?? null,
    likes: metricInteger(likes),
    comments: metricInteger(comments),
    favorites: metricInteger(favorites),
    shares: metricInteger(shares),
    plays: metricInteger(plays),
    extra: extra && typeof extra === 'object' && !Array.isArray(extra) ? extra : {},
  };
}

export function normalizeDouyinPost(item) {
  const stats = item?.statistics ?? {};
  const id = firstText(item, ['aweme_id', 'awemeId', 'item_id', 'id']);
  const shareUrl = firstText(item, ['share_url', 'shareUrl']);
  return makePost({
    postKey: id,
    title: firstText(item, ['desc', 'item_title', 'caption']),
    url: shareUrl || (id ? `https://www.douyin.com/video/${encodeURIComponent(id)}` : null),
    publishedAt: epochToIso(item?.create_time ?? item?.createTime),
    contentType: Array.isArray(item?.images) && item.images.length ? 'image_text' : 'video',
    likes: firstNumber(stats, ['digg_count', 'diggCount']),
    comments: firstNumber(stats, ['comment_count', 'commentCount']),
    favorites: firstNumber(stats, ['collect_count', 'collectCount']),
    shares: firstNumber(stats, ['share_count', 'shareCount']),
    plays: firstNumber(stats, ['play_count', 'playCount']),
    extra: { awemeType: item?.aweme_type ?? null },
  });
}

export function normalizeXhsPost(note) {
  const id = firstText(note, ['id', 'note_id', 'noteId', 'noteID']);
  const token = firstText(note, ['xsec_token', 'xsecToken']);
  return makePost({
    postKey: id,
    title: firstText(note, ['display_title', 'displayTitle', 'title']),
    url: id
      ? `https://www.xiaohongshu.com/explore/${encodeURIComponent(id)}${token ? `?xsec_token=${encodeURIComponent(token)}&xsec_source=pc_creatormng` : ''}`
      : null,
    publishedAt: chinaTimeToIso(note?.time) ?? epochToIso(note?.visible_time ?? note?.visibleTime),
    contentType: String(note?.type ?? '').toLowerCase() === 'video' ? 'video' : 'image_text',
    likes: firstNumber(note, ['likes', 'like_count', 'likeCount']),
    comments: firstNumber(note, ['comments_count', 'commentsCount', 'comment_count', 'commentCount']),
    favorites: firstNumber(note, ['collected_count', 'collectedCount', 'collect_count']),
    shares: firstNumber(note, ['shared_count', 'sharedCount', 'share_count']),
    plays: firstNumber(note, ['view_count', 'viewCount', 'play_count']),
    extra: { sticky: Boolean(note?.sticky) },
  });
}

export function normalizeWechatChannelsPost(item) {
  return makePost({
    postKey: item?.objectId ?? item?.object_id ?? item?.exportId ?? item?.id,
    title: firstText(item, ['desc', 'description', 'title', 'content']),
    url: firstText(item, ['shareUrl', 'share_url', 'shortUrl', 'short_url', 'feedUrl', 'feed_url', 'shareLink', 'share_link', 'url']),
    publishedAt: epochToIso(item?.createTime ?? item?.create_time ?? item?.publishTime ?? item?.publish_time),
    contentType: 'video',
    likes: firstNumber(item, ['likeCount', 'like_count', 'likeNum', 'like_num']),
    comments: firstNumber(item, ['commentCount', 'comment_count', 'commentNum', 'comment_num']),
    favorites: firstNumber(item, ['favCount', 'fav_count', 'favoriteCount', 'favorite_count']),
    shares: firstNumber(item, ['forwardCount', 'forward_count', 'shareCount', 'share_count']),
    plays: firstNumber(item, ['readCount', 'read_count', 'playCount', 'play_count']),
    extra: { followCount: firstNumber(item, ['followCount', 'follow_count']) },
  });
}

export function normalizeKuaishouCard(card) {
  const info = card?.info ?? card ?? {};
  const workId = firstText(info, ['workId', 'work_id', 'photoId', 'photo_id', 'id']);
  return makePost({
    postKey: workId,
    title: firstText(info, ['title', 'caption', 'desc', 'description', 'videoTitle']) || card?.text || '',
    url: firstText(info, ['shareUrl', 'share_url', 'url']) || (workId ? `https://www.kuaishou.com/short-video/${encodeURIComponent(workId)}` : null),
    publishedAt: epochToIso(info?.uploadTime ?? info?.upload_time ?? info?.createTime ?? info?.create_time),
    contentType: 'video',
    likes: firstNumber(info, ['likeCount', 'like_count', 'likes']),
    comments: firstNumber(info, ['commentCount', 'comment_count', 'comments']),
    favorites: null,
    shares: null,
    plays: firstNumber(info, ['playCount', 'play_count', 'viewCount', 'view_count']),
  });
}

function maybeJson(value) {
  if (typeof value !== 'string') return value && typeof value === 'object' ? value : null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/**
 * The official-account publish record API double-encodes both `publish_page`
 * and each `publish_info`. Extract every article across page batches.
 */
export function extractWechatOfficialPosts(json) {
  const publishPage = maybeJson(json?.publish_page) ?? maybeJson(json) ?? {};
  const totalCount = metricInteger(publishPage.total_count ?? publishPage.totalCount) ?? 0;
  const posts = [];
  const seen = new Set();
  for (const record of Array.isArray(publishPage.publish_list) ? publishPage.publish_list : []) {
    const info = maybeJson(record?.publish_info) ?? record ?? {};
    const candidates = [info.appmsg_info, info.appmsgex, info.appmsg_list, info.appmsgInfo, info.appmsgs].find(Array.isArray);
    const articles = candidates ?? (info.title || info.appmsgid ? [info] : []);
    for (const article of articles) {
      if (!article || article.is_deleted || article.isDeleted) continue;
      const key = firstText(article, ['appmsgid', 'appmsg_id', 'appmsgId', 'msgid']) || firstText(article, ['content_url', 'contentUrl', 'title']);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const oldLike = firstNumber(article, ['old_like_num', 'old_like_count', 'oldLikeNum']);
      const like = firstNumber(article, ['like_num', 'like_count', 'likeCount']);
      posts.push(
        makePost({
          postKey: key,
          title: firstText(article, ['title', 'appmsg_title']),
          url: firstText(article, ['content_url', 'contentUrl', 'url']),
          publishedAt:
            chinaTimeToIso(
              info?.sent_info?.time ??
                info?.sent_info?.publish_time ??
                info?.sent_info?.publishTime ??
                article?.publish_time ??
                article?.publishTime ??
                info?.publish_time,
            ) ?? epochToIso(article?.publish_time ?? info?.sent_info?.time),
          contentType: 'article',
          likes: oldLike ?? like,
          comments: firstNumber(article, ['comment_num', 'comment_count', 'commentNum', 'commentCount']),
          favorites: firstNumber(article, ['collect_num', 'collect_count', 'favorite_num', 'star_num']),
          shares: firstNumber(article, ['share_num', 'share_count', 'shareNum']),
          plays: firstNumber(article, ['read_num', 'read_count', 'readNum']),
          extra: oldLike !== null && like !== null ? { zaikan: like } : {},
        }),
      );
    }
  }
  return { posts, totalCount };
}

function notify(onProgress, message) {
  try {
    onProgress?.({ message });
  } catch {
    // progress is best-effort only
  }
}

async function withSession(platform, { config, profileDir, signal, onProgress }, work) {
  let handle;
  try {
    notify(onProgress, `正在打开${PLATFORM_NAMES[platform]}创作者中心…`);
    handle = await launchSession({ profileDir, config, signal, platformName: PLATFORM_NAMES[platform] });
    return await work(handle);
  } catch (error) {
    if (isAbortLike(error) || signal?.aborted) throw abortError(signal?.reason ?? error);
    if (isClosedError(error)) {
      throw new DriverError('同步窗口已被关闭，作品数据没有更新。', 'BROWSER_CLOSED', {
        detail: error?.message,
        cause: error,
      });
    }
    throw normalizeUnexpectedError(error, PLATFORM_NAMES[platform]);
  } finally {
    await handle?.close();
  }
}

async function waitFor(predicate, { timeout = 15_000, interval = 400, signal } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw abortError(signal.reason);
    if (await predicate()) return true;
    await pause(interval, signal);
  }
  return false;
}

function expired(platform) {
  return new DriverError(`${PLATFORM_NAMES[platform]}登录已失效，请到“账号管理”重新登录后再同步。`, 'SESSION_EXPIRED');
}

function addUnique(map, posts) {
  let added = 0;
  for (const post of posts) {
    if (!post?.postKey) continue;
    if (!map.has(post.postKey)) added += 1;
    map.set(post.postKey, post);
  }
  return added;
}

async function syncDouyin({ config, profileDir, signal, onProgress }) {
  return withSession('douyin', { config, profileDir, signal, onProgress }, async ({ page, session }) => {
    const collected = new Map();
    let apiSeen = false;
    let expectedTotal = null;
    page.on('response', async (response) => {
      if (!response.url().includes('/janus/douyin/creator/pc/work_list')) return;
      try {
        const data = await response.json();
        if (data?.status_code !== 0) return;
        apiSeen = true;
        if (Number.isFinite(Number(data.total))) expectedTotal = Math.max(expectedTotal ?? 0, Number(data.total));
        addUnique(collected, (data.aweme_list ?? []).map(normalizeDouyinPost));
      } catch {
        // Ignore a body that the page has already discarded.
      }
    });
    await gotoPage(page, 'https://creator.douyin.com/creator-micro/content/manage?enter_from=publish', {
      config,
      signal,
      session,
      platformName: PLATFORM_NAMES.douyin,
    });
    await waitFor(() => apiSeen || page.url().includes('/login'), { timeout: 25_000, signal });
    if (page.url().includes('/login') || (await visibleText(page, /扫码登录|手机号登录/))) throw expired('douyin');
    if (!apiSeen) {
      throw new DriverError('没有收到抖音作品列表数据，请确认登录态或稍后重试。', 'METRICS_API_NOT_RECEIVED');
    }
    let stagnant = 0;
    for (let round = 0; round < 30 && (expectedTotal === null || collected.size < expectedTotal); round += 1) {
      const before = collected.size;
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)).catch(() => {});
      await page.mouse.wheel(0, 4000).catch(() => {});
      await pause(1800, signal);
      if (collected.size === before) {
        stagnant += 1;
        if (stagnant >= 3) break;
      } else {
        stagnant = 0;
      }
    }
    if (expectedTotal !== null && collected.size < expectedTotal) {
      throw new DriverError(`只读取到 ${collected.size}/${expectedTotal} 个抖音作品，未写入不完整的数据。`, 'METRICS_PARTIAL');
    }
    notify(onProgress, `抖音读取完成：${collected.size} 个作品`);
    return { posts: [...collected.values()] };
  });
}

async function syncXiaohongshu({ config, profileDir, signal, onProgress }) {
  return withSession('xiaohongshu', { config, profileDir, signal, onProgress }, async ({ page, session }) => {
    const collected = new Map();
    let apiSeen = false;
    let ended = false;
    page.on('response', async (response) => {
      if (!response.url().includes('/api/galaxy/v2/creator/note/user/posted')) return;
      try {
        const data = await response.json();
        if (data?.code !== 0 && data?.success !== true) return;
        apiSeen = true;
        if (Number(data?.data?.page) === -1) ended = true;
        addUnique(collected, (data?.data?.notes ?? []).map(normalizeXhsPost));
      } catch {
        // Ignore a body that the page has already discarded.
      }
    });
    await gotoPage(page, 'https://creator.xiaohongshu.com/new/note-manager', {
      config,
      signal,
      session,
      platformName: PLATFORM_NAMES.xiaohongshu,
    });
    await waitFor(() => apiSeen || page.url().includes('/login'), { timeout: 25_000, signal });
    if (page.url().includes('/login') || (await visibleText(page, /扫码登录|手机号登录/))) throw expired('xiaohongshu');
    if (!apiSeen) {
      throw new DriverError('没有收到小红书笔记列表数据，请确认登录态或稍后重试。', 'METRICS_API_NOT_RECEIVED');
    }
    let stagnant = 0;
    for (let round = 0; round < 30 && !ended; round += 1) {
      const before = collected.size;
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)).catch(() => {});
      await page.mouse.wheel(0, 4000).catch(() => {});
      await pause(1800, signal);
      if (collected.size === before) {
        stagnant += 1;
        if (stagnant >= 3) break;
      } else {
        stagnant = 0;
      }
    }
    if (!ended && collected.size > 0) {
      throw new DriverError(`小红书笔记列表未读完（已读取 ${collected.size} 条），未写入不完整的数据。`, 'METRICS_PARTIAL');
    }
    notify(onProgress, `小红书读取完成：${collected.size} 篇笔记`);
    return { posts: [...collected.values()] };
  });
}

async function syncKuaishou({ config, profileDir, signal, onProgress }) {
  return withSession('kuaishou', { config, profileDir, signal, onProgress }, async ({ page, session }) => {
    let expectedTotal = null;
    let apiSeen = false;
    page.on('response', async (response) => {
      if (!response.url().includes('/rest/cp/works/v2/video/pc/photo/list')) return;
      try {
        const data = await response.json();
        if (data?.result !== 1) return;
        apiSeen = true;
        if (Number.isFinite(Number(data?.data?.total))) expectedTotal = Number(data.data.total);
      } catch {
        // Ignore a body that the page has already discarded.
      }
    });
    await gotoPage(page, 'https://cp.kuaishou.com/article/manage/video', {
      config,
      signal,
      session,
      platformName: PLATFORM_NAMES.kuaishou,
    });
    await pause(3500, signal);
    if (page.url().includes('passport') || page.url().includes('/login') || (await visibleText(page, /立即登录|扫码登录/))) {
      throw expired('kuaishou');
    }
    const readCards = async () => {
      const cards = await page.evaluate(() => {
        const clean = (value) => (typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null);
        const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
        return Array.from(document.querySelectorAll('.video-item')).map((element) => {
          const vue = element.__vue__;
          const info = (vue && (vue.videoInfo || (vue.$props && vue.$props.videoInfo))) || {};
          return {
            workId: text(info.workId) || text(info.work_id) || text(info.photoId) || null,
            title: text(info.title) || text(info.caption) || text(info.desc) || text(info.description) || null,
            likeCount: clean(info.likeCount),
            commentCount: clean(info.commentCount),
            playCount: clean(info.playCount),
            uploadTime: info.uploadTime ?? info.createTime ?? null,
            text: (element.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300),
          };
        });
      });
      const cardsWithIds = cards.filter((card) => card.workId);
      return cardsWithIds.map((card) => normalizeKuaishouCard({ info: card }));
    };
    await waitFor(async () => apiSeen || (await page.locator('.video-item').count()) > 0 || (await page.getByText(/共0个作品/).count()) > 0, {
      timeout: 20_000,
      signal,
    });
    const collected = new Map();
    addUnique(collected, await readCards());
    let stagnant = 0;
    for (let round = 0; round < 30; round += 1) {
      if (expectedTotal !== null && collected.size >= expectedTotal) break;
      const before = collected.size;
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)).catch(() => {});
      await page.mouse.wheel(0, 4000).catch(() => {});
      await pause(1800, signal);
      addUnique(collected, await readCards());
      if (collected.size === before) {
        stagnant += 1;
        if (stagnant >= 3) break;
      } else {
        stagnant = 0;
      }
    }
    if (expectedTotal === null && collected.size === 0) {
      const body = await page.locator('body').first().innerText().catch(() => '');
      if (!/共0个作品|暂无相关搜索结果/.test(body)) {
        throw new DriverError('没有收到快手作品列表数据，请确认登录态或稍后重试。', 'METRICS_API_NOT_RECEIVED');
      }
    }
    if (expectedTotal !== null && collected.size < expectedTotal) {
      throw new DriverError(`只读取到 ${collected.size}/${expectedTotal} 个快手作品，未写入不完整的数据。`, 'METRICS_PARTIAL');
    }
    notify(onProgress, `快手读取完成：${collected.size} 个作品`);
    return { posts: [...collected.values()] };
  });
}

async function openWechatChannelsVideoList(page, { signal }) {
  const contentLink = page.locator('a').filter({ hasText: '内容管理' }).first();
  if ((await contentLink.count()) > 0) {
    await contentLink.click({ timeout: 5000 }).catch(() => {});
    await pause(650, signal);
  }
  const videoLink = page.getByText('视频', { exact: true }).filter({ visible: true }).first();
  if ((await videoLink.count()) > 0) await videoLink.click({ timeout: 5000 }).catch(() => {});
}

async function syncWechatChannels({ config, profileDir, signal, onProgress }) {
  return withSession('wechat_channels', { config, profileDir, signal, onProgress }, async ({ page, session }) => {
    const collected = new Map();
    let apiSeen = false;
    let expectedTotal = null;
    page.on('response', async (response) => {
      if (!response.url().includes('/post/post_list')) return;
      try {
        const data = await response.json();
        if (data?.errCode !== 0) return;
        apiSeen = true;
        const total = Number(data?.data?.totalCount ?? data?.data?.total_count);
        if (Number.isFinite(total)) expectedTotal = Math.max(expectedTotal ?? 0, total);
        addUnique(collected, (data?.data?.list ?? []).map(normalizeWechatChannelsPost));
      } catch {
        // Ignore a body that the page has already discarded.
      }
    });
    await gotoPage(page, 'https://channels.weixin.qq.com/platform', {
      config,
      signal,
      session,
      platformName: PLATFORM_NAMES.wechat_channels,
    });
    await pause(2800, signal);
    if (page.url().includes('/login') || (await visibleText(page, /扫码登录|登录/))) throw expired('wechat_channels');
    await openWechatChannelsVideoList(page, { signal });
    await waitFor(() => apiSeen || page.url().includes('/login'), { timeout: 25_000, signal });
    if (page.url().includes('/login')) throw expired('wechat_channels');
    if (!apiSeen) {
      throw new DriverError('没有收到微信视频号作品列表数据，请确认登录态或稍后重试。', 'METRICS_API_NOT_RECEIVED');
    }
    let stagnant = 0;
    for (let round = 0; round < 30 && (expectedTotal === null || collected.size < expectedTotal); round += 1) {
      const before = collected.size;
      let clicked = false;
      for (const frame of page.frames()) {
        for (const selector of ['button:has-text("下一页")', '[aria-label="下一页"]', '.ant-pagination-next', '.weui-desktop-pagination__nav']) {
          const next = frame.locator(selector).filter({ visible: true }).first();
          if ((await next.count().catch(() => 0)) > 0 && (await next.isEnabled().catch(() => false))) {
            await next.click({ timeout: 3000 }).catch(() => {});
            clicked = true;
            break;
          }
        }
        if (clicked) break;
      }
      if (!clicked) {
        for (const frame of page.frames()) {
          await frame.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
        }
        await page.mouse.wheel(0, 3000).catch(() => {});
      }
      await pause(1800, signal);
      if (collected.size === before) {
        stagnant += 1;
        if (stagnant >= 3) break;
      } else {
        stagnant = 0;
      }
    }
    if (expectedTotal !== null && collected.size < expectedTotal) {
      throw new DriverError(`只读取到 ${collected.size}/${expectedTotal} 个视频号作品，未写入不完整的数据。`, 'METRICS_PARTIAL');
    }
    notify(onProgress, `微信视频号读取完成：${collected.size} 个作品`);
    return { posts: [...collected.values()] };
  });
}

async function syncWechatOfficial({ config, profileDir, signal, onProgress }) {
  return withSession('wechat_official', { config, profileDir, signal, onProgress }, async ({ page, session }) => {
    await gotoPage(page, 'https://mp.weixin.qq.com/', {
      config,
      signal,
      session,
      platformName: PLATFORM_NAMES.wechat_official,
    });
    await pause(2500, signal);
    let homeUrl;
    try {
      homeUrl = new URL(page.url());
    } catch {
      throw expired('wechat_official');
    }
    const token = homeUrl.searchParams.get('token') ?? '';
    if (homeUrl.hostname !== 'mp.weixin.qq.com' || homeUrl.pathname !== '/cgi-bin/home' || !/^\d{5,15}$/.test(token)) {
      throw expired('wechat_official');
    }
    const collected = new Map();
    let totalCount = 0;
    let begin = 0;
    for (let pageIndex = 0; pageIndex < 30; pageIndex += 1) {
      const listUrl = `https://mp.weixin.qq.com/cgi-bin/appmsgpublish?sub=list&begin=${begin}&count=10&token=${encodeURIComponent(token)}&lang=zh_CN`;
      await gotoPage(page, listUrl, { config, signal, session, platformName: PLATFORM_NAMES.wechat_official });
      if (page.url().includes('login')) throw expired('wechat_official');
      // The records page renders the `publish_page` object in an inline script
      // as a top-level `let`. It is not an XHR response, so read the variable
      // from the page after the document has loaded.
      let data = null;
      for (let attempt = 0; attempt < 30 && !data; attempt += 1) {
        data = await page
          .evaluate(() => {
            try {
              return typeof publish_page === 'undefined' ? null : publish_page;
            } catch {
              return null;
            }
          })
          .catch(() => null);
        if (!data) await pause(300, signal);
      }
      if (!data) {
        throw new DriverError('没有读取到微信公众号发表记录页的数据，请确认登录态或稍后重试。', 'METRICS_API_NOT_RECEIVED');
      }
      if (data?.base_resp && data.base_resp.ret !== 0) {
        throw new DriverError(`微信公众号发表记录接口报错：${data?.base_resp?.err_msg ?? data?.base_resp?.ret}`, 'METRICS_API_ERROR');
      }
      const parsed = extractWechatOfficialPosts({ publish_page: data });
      totalCount = Math.max(totalCount, parsed.totalCount);
      const added = addUnique(collected, parsed.posts);
      if (parsed.posts.length === 0 || added === 0) break;
      begin += 10;
      if (totalCount > 0 && begin >= totalCount) break;
    }
    if (totalCount > 0 && collected.size === 0) {
      throw new DriverError(`微信公众号显示有 ${totalCount} 次发表，但没有解析到文章数据。`, 'METRICS_BAD_RESPONSE');
    }
    notify(onProgress, `微信公众号读取完成：${collected.size} 篇文章`);
    return { posts: [...collected.values()] };
  });
}

export const METRICS_DRIVERS = Object.freeze({
  douyin: syncDouyin,
  xiaohongshu: syncXiaohongshu,
  kuaishou: syncKuaishou,
  wechat_channels: syncWechatChannels,
  wechat_official: syncWechatOfficial,
});
