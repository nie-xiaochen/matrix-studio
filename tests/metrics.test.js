import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import {
  extractWechatOfficialPosts,
  normalizeDouyinPost,
  normalizeKuaishouCard,
  normalizeWechatChannelsPost,
  normalizeXhsPost,
} from '../src/metrics-drivers.js';

function tempDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'douflow-metrics-test-'));
  const store = new Store(path.join(dir, 'test.sqlite'));
  t.after(() => {
    try {
      store.close();
    } catch {
      // already closed
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, store };
}

test('post metrics replace per account, keep sync state and cascade on account delete', (t) => {
  const { store } = tempDb(t);
  const account = store.createAccount({ name: '指标持久化账号', platform: 'douyin' });
  const syncedAt = '2026-12-25T12:00:00.000Z';
  const count = store.replacePostMetrics(
    account.id,
    'douyin',
    [
      { postKey: 'post-1', title: '第一条', likes: 12, comments: 1, favorites: 1, shares: 0, plays: 163 },
      { postKey: 'post-1', title: '重复的同一作品', likes: 99 },
      { postKey: 'post-2', title: '第二条', likes: null, comments: null },
    ],
    syncedAt,
  );
  assert.equal(count, 2);
  let posts = store.listPostMetrics();
  assert.equal(posts.length, 2);
  assert.equal(posts.find((post) => post.postKey === 'post-1').likes, 12);
  assert.equal(posts.find((post) => post.postKey === 'post-2').likes, null);
  store.setMetricsSyncSuccess(account.id, { syncedAt, postCount: 2 });
  let state = store.listMetricsSyncStates().find((item) => item.accountId === account.id);
  assert.equal(state.postCount, 2);
  assert.equal(state.error, null);
  assert.equal(state.syncedAt, syncedAt);

  store.setMetricsSyncError(account.id, '模拟同步失败');
  state = store.listMetricsSyncStates().find((item) => item.accountId === account.id);
  assert.equal(state.error, '模拟同步失败');
  assert.equal(state.syncedAt, syncedAt, 'failure keeps the last successful sync time');
  assert.equal(store.listPostMetrics().length, 2, 'failure keeps previous rows');

  store.replacePostMetrics(account.id, 'douyin', [{ postKey: 'post-2', title: '第二条', likes: 20 }], '2026-12-25T13:00:00.000Z');
  posts = store.listPostMetrics();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].likes, 20);

  assert.equal(store.deleteAccount(account.id), true);
  assert.equal(store.listPostMetrics().length, 0);
  assert.equal(store.listMetricsSyncStates().length, 0);
});

test('platform post normalizers map likes, related metrics and publish time', () => {
  const douyin = normalizeDouyinPost({
    aweme_id: '1000000000000000001',
    desc: '示例作品 #旅行',
    create_time: 1798179382,
    share_url: 'https://www.iesdouyin.com/share/video/1000000000000000001/',
    statistics: {
      digg_count: 0,
      comment_count: 0,
      share_count: 0,
      collect_count: 0,
      play_count: 5,
    },
  });
  assert.equal(douyin.postKey, '1000000000000000001');
  assert.equal(douyin.likes, 0);
  assert.equal(douyin.plays, 5);
  assert.equal(douyin.publishedAt, '2026-12-25T06:16:22.000Z');
  assert.match(douyin.url, /share\/video\/1000000000000000001/);
  assert.equal(normalizeDouyinPost({ aweme_id: '12345', desc: '无分享链接' }).url, 'https://www.douyin.com/video/12345');

  const xhs = normalizeXhsPost({
    id: '000000000000000000000001',
    display_title: '视频',
    time: '2026-12-25 16:05',
    type: 'video',
    likes: 9,
    comments_count: 2,
    collected_count: 3,
    shared_count: 1,
    view_count: 88,
    xsec_token: 'demo-only',
  });
  assert.equal(xhs.postKey, '000000000000000000000001');
  assert.equal(xhs.likes, 9);
  assert.equal(xhs.comments, 2);
  assert.equal(xhs.favorites, 3);
  assert.equal(xhs.shares, 1);
  assert.equal(xhs.plays, 88);
  assert.equal(xhs.publishedAt, '2026-12-25T08:05:00.000Z');
  assert.match(xhs.url, /\/explore\/000000000000000000000001\?xsec_token=demo-only/);

  const channels = normalizeWechatChannelsPost({
    objectId: 'export-1',
    desc: '视频号作品',
    readCount: 163,
    likeCount: 12,
    commentCount: 1,
    favCount: 2,
    forwardCount: 3,
  });
  assert.equal(channels.likes, 12);
  assert.equal(channels.plays, 163);
  assert.equal(channels.favorites, 2);
  assert.equal(channels.shares, 3);

  const kuaishou = normalizeKuaishouCard({
    info: {
      workId: '3xabc',
      caption: '快手作品',
      playCount: 100,
      likeCount: 8,
      commentCount: 4,
      uploadTime: 1798179382000,
    },
  });
  assert.equal(kuaishou.postKey, '3xabc');
  assert.equal(kuaishou.likes, 8);
  assert.equal(kuaishou.comments, 4);
  assert.equal(kuaishou.plays, 100);
  assert.equal(kuaishou.shares, null);
  assert.equal(kuaishou.favorites, null);
  assert.equal(kuaishou.url, 'https://www.kuaishou.com/short-video/3xabc');
});

test('WeChat Official publish_page double JSON is flattened across articles', () => {
  const publishInfo = {
    sent_info: { time: '2026-12-25 16:05' },
    appmsg_info: [
      {
        appmsgid: 'article-1',
        title: '公众号文章一',
        content_url: 'https://mp.weixin.qq.com/s?__biz=test&amp;mid=1',
        read_num: 120,
        old_like_num: 7,
        like_num: 3,
        comment_num: 2,
        share_num: 4,
        is_deleted: false,
      },
      { appmsgid: 'article-deleted', title: '已删除文章', is_deleted: true },
    ],
  };
  const json = {
    base_resp: { ret: 0 },
    publish_page: JSON.stringify({
      total_count: 1,
      publish_list: [{ publish_info: JSON.stringify(publishInfo) }],
    }),
  };
  const result = extractWechatOfficialPosts(json);
  assert.equal(result.totalCount, 1);
  assert.equal(result.posts.length, 1);
  const post = result.posts[0];
  assert.equal(post.postKey, 'article-1');
  assert.equal(post.title, '公众号文章一');
  assert.equal(post.likes, 7);
  assert.equal(post.comments, 2);
  assert.equal(post.shares, 4);
  assert.equal(post.plays, 120);
  assert.equal(post.extra.zaikan, 3);
  assert.equal(post.url, 'https://mp.weixin.qq.com/s?__biz=test&mid=1');
  assert.equal(post.publishedAt, '2026-12-25T08:05:00.000Z');
});
