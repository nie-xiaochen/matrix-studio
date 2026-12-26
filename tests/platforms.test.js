import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT_TYPES, DEFAULT_PLATFORM, PLATFORM_IDS, PLATFORMS } from '../src/platforms.js';
import { adaptXiaohongshuTitle } from '../src/xiaohongshu-driver.js';
import { buildKuaishouCaption } from '../src/kuaishou-driver.js';
import { formatWechatShortTitle } from '../src/wechat-channels-driver.js';

test('platform registry covers video platforms and WeChat official accounts', () => {
  assert.deepEqual(PLATFORM_IDS, ['douyin', 'xiaohongshu', 'kuaishou', 'wechat_channels', 'wechat_official']);
  assert.equal(DEFAULT_PLATFORM, 'douyin');
  assert.equal(PLATFORMS.xiaohongshu.name, '小红书');
  assert.equal(PLATFORMS.wechat_channels.name, '微信视频号');
  assert.equal(PLATFORMS.xiaohongshu.titleMax, 20);
  assert.equal(PLATFORMS.kuaishou.tagsMax, 3);
  assert.ok(PLATFORMS.douyin.notes.length > 0);
  assert.deepEqual(PLATFORMS.xiaohongshu.contentTypes, ['video', 'image_text']);
  assert.deepEqual(PLATFORMS.wechat_official.contentTypes, ['article']);
  assert.equal(PLATFORMS.wechat_official.titleMax, 64);
  assert.equal(PLATFORMS.wechat_official.tagsMax, 0);
  assert.equal(CONTENT_TYPES.image_text.name, '图文笔记');
  assert.equal(CONTENT_TYPES.article.name, '公众号文章');
});

test('Xiaohongshu title adaptation trims to 20 code points without splitting emoji', () => {
  const title = '一'.repeat(19) + '😀' + '尾';
  const adapted = adaptXiaohongshuTitle(title);
  assert.equal(Array.from(adapted).length, 20);
  assert.equal(adapted.endsWith('😀'), true);
  assert.equal(adaptXiaohongshuTitle('  短标题  '), '短标题');
});

test('Kuaishou caption combines title and description into the single caption field', () => {
  assert.equal(buildKuaishouCaption({ title: '标题', description: '简介' }), '标题\n简介');
  assert.equal(buildKuaishouCaption({ title: '标题', description: '' }), '标题');
  assert.equal(buildKuaishouCaption({ title: '', description: '简介' }), '简介');
  assert.equal(buildKuaishouCaption({ title: '一样', description: '一样' }), '一样');
});

test('WeChat short title is padded/filtered to the 7–15 character window', () => {
  const empty = formatWechatShortTitle('');
  assert.ok(Array.from(empty).length >= 7 && Array.from(empty).length <= 15);
  const long = formatWechatShortTitle('这是一个特别特别长而且包含！标点符号、还有空格的微信视频号标题');
  assert.ok(Array.from(long).length >= 7 && Array.from(long).length <= 15);
  assert.ok(!long.includes('！'));
  const short = formatWechatShortTitle('周末');
  assert.ok(Array.from(short).length >= 7 && Array.from(short).length <= 15);
  assert.ok(short.startsWith('周末'));
  assert.equal(formatWechatShortTitle('ISO 9001 认证指南'), 'ISO9001认证指南');
});
