import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ValidationError,
  SCHEDULE_LIMITS,
  charLength,
  parseTags,
  validateAccountInput,
  validateTaskInput,
  validateVideoMeta,
  validateImageMeta,
} from '../src/validation.js';

test('parseTags accepts comma, Chinese comma, whitespace and leading hashes', () => {
  assert.deepEqual(parseTags('旅行, #日常  vlog，＃海边、#旅行'), ['旅行', '日常', 'vlog', '海边']);
  assert.deepEqual(parseTags(['#a', 'b c', 'a']), ['a', 'b', 'c']);
  assert.deepEqual(parseTags(''), []);
  assert.deepEqual(parseTags(undefined), []);
});

test('parseTags enforces count and per-tag length limits', () => {
  const eleven = Array.from({ length: 11 }, (_, index) => `tag${index}`).join(' ');
  assert.throws(() => parseTags(eleven), (error) => error instanceof ValidationError && error.field === 'tags');
  assert.throws(() => parseTags('a'.repeat(25)), /单个话题不能超过/);
});

test('validateAccountInput trims and enforces limits', () => {
  assert.deepEqual(validateAccountInput({ name: '  主号  ', note: '  日常  ' }), {
    name: '主号',
    note: '日常',
    platform: 'douyin',
  });
  assert.equal(validateAccountInput({ name: '红书号', platform: 'xiaohongshu' }).platform, 'xiaohongshu');
  assert.throws(() => validateAccountInput({ name: '未知', platform: 'weibo' }), /不支持的发布平台/);
  assert.throws(() => validateAccountInput({ name: '   ' }), /请填写账号名称/);
  assert.throws(() => validateAccountInput({ name: 'a'.repeat(31) }), /账号名称不能超过/);
  assert.throws(() => validateAccountInput({ name: '主号', note: 'a'.repeat(121) }), /备注不能超过/);
});

test('validateTaskInput applies platform-specific title and tag limits', () => {
  const longTitle = '标'.repeat(21);
  assert.doesNotThrow(() => validateTaskInput({ accountId: 'a', title: longTitle }));
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: longTitle }, { platform: 'xiaohongshu' }),
    /小红书.*20/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '标题', tags: 'a b c d' }, { platform: 'kuaishou' }),
    /话题最多 3 个/,
  );
  assert.equal(
    validateTaskInput({ accountId: 'a', title: '标题', tags: 'a b c d' }).tags.length,
    4,
    'four tags remain valid on Douyin',
  );
  assert.equal(validateTaskInput({ accountId: 'a', title: '标题', platform: 'wechat_channels' }).platform, 'wechat_channels');
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '标题' }, { platform: 'weibo' }),
    /不支持的发布平台/,
  );
});

test('validateTaskInput normalizes fields and supports both modes', () => {
  const result = validateTaskInput({
    accountId: 'acc-1',
    title: '  你好\n世界  ',
    description: '  第一行\r\n第二行  ',
    tags: '旅行 #日常 旅行',
    mode: 'auto',
  });
  assert.equal(result.title, '你好 世界');
  assert.equal(result.description, '第一行\n第二行');
  assert.deepEqual(result.tags, ['旅行', '日常']);
  assert.equal(result.mode, 'auto');
  assert.equal(validateTaskInput({ accountId: 'a', title: 't' }).mode, 'confirm');
});

test('validateTaskInput rejects missing title, long title, bad mode and oversized copy', () => {
  assert.throws(() => validateTaskInput({ accountId: 'a', title: '  ' }), /请填写作品标题/);
  assert.throws(() => validateTaskInput({ accountId: 'a', title: '字'.repeat(31) }), /不能超过 30/);
  assert.throws(() => validateTaskInput({ accountId: 'a', title: '标题', mode: 'later' }), /发布模式只能/);
  assert.throws(() => validateTaskInput({ accountId: '', title: '标题' }), /请选择发布账号/);
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '标题', description: '字'.repeat(995), tags: 'abcd efgh' }),
    /简介与话题合计/,
  );
  // Exactly 1000 characters including the newline and hashtag line is allowed.
  const description = '字'.repeat(994);
  assert.equal(validateTaskInput({ accountId: 'a', title: '标题', description, tags: 'abcd' }).description.length, 994);
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '标题', description, tags: 'abcde' }),
    /简介与话题合计/,
  );
});

test('charLength counts code points rather than UTF-16 units', () => {
  assert.equal(charLength('你好'), 2);
  assert.equal(charLength('😀'), 1);
});

test('validateVideoMeta checks extension, emptiness and maximum size', () => {
  const options = { allowedExtensions: ['.mp4', '.mov'], maxBytes: 1024 };
  assert.deepEqual(validateVideoMeta({ originalName: 'clip.MP4', size: 1024 }, options), {
    extension: '.mp4',
    originalName: 'clip.MP4',
  });
  assert.throws(() => validateVideoMeta({ originalName: 'clip.avi', size: 10 }, options), /仅支持/);
  assert.throws(() => validateVideoMeta({ originalName: 'clip.mp4', size: 0 }, options), /视频文件为空/);
  assert.throws(() => validateVideoMeta({ originalName: 'clip.mp4', size: 1025 }, options), /大小限制/);
});

test('validateTaskInput supports XHS image-text and WeChat official articles', () => {
  const note = validateTaskInput(
    {
      accountId: 'a',
      title: '周末散步',
      description: '第一段正文',
      tags: '日常 拍照',
      contentType: 'image_text',
    },
    { platform: 'xiaohongshu', imageCount: 3 },
  );
  assert.equal(note.platform, 'xiaohongshu');
  assert.equal(note.contentType, 'image_text');
  assert.deepEqual(note.tags, ['日常', '拍照']);
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '标题', contentType: 'image_text' }, { platform: 'douyin', imageCount: 1 }),
    /不支持.*图文笔记/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '标题', contentType: 'image_text' }, { platform: 'xiaohongshu', imageCount: 0 }),
    /1–18 张图片/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '标题', contentType: 'image_text' }, { platform: 'xiaohongshu', imageCount: 19 }),
    /1–18 张图片/,
  );

  const article = validateTaskInput(
    {
      accountId: 'a',
      title: '文'.repeat(64),
      description: '正'.repeat(20_000),
      tags: '',
      contentType: 'article',
    },
    { platform: 'wechat_official', imageCount: 1 },
  );
  assert.equal(article.platform, 'wechat_official');
  assert.equal(article.contentType, 'article');
  assert.deepEqual(article.tags, []);
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '文'.repeat(65), contentType: 'article' }, { platform: 'wechat_official', imageCount: 1 }),
    /不能超过 64/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '文章', contentType: 'article' }, { platform: 'wechat_official', imageCount: 0 }),
    /1 张封面/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '文章', tags: '话题', contentType: 'article' }, { platform: 'wechat_official', imageCount: 1 }),
    /不支持话题/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '文章', contentType: 'article' }, { platform: 'douyin', imageCount: 1 }),
    /不支持.*公众号文章/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: '标题', contentType: 'podcast' }),
    /不支持的发布形式/,
  );
});

test('validateImageMeta checks image formats, emptiness and maximum size', () => {
  const options = { allowedExtensions: ['.jpg', '.png', '.webp'], maxBytes: 1024 };
  assert.deepEqual(validateImageMeta({ originalName: 'cover.PNG', size: 1024 }, options), {
    extension: '.png',
    originalName: 'cover.PNG',
  });
  assert.throws(() => validateImageMeta({ originalName: 'cover.gif', size: 10 }, options), /仅支持/);
  assert.throws(() => validateImageMeta({ originalName: 'cover.jpg', size: 0 }, options), /图片文件为空/);
  assert.throws(() => validateImageMeta({ originalName: 'cover.jpg', size: 1025 }, options), /大小限制/);
});

test('validateTaskInput accepts an optional future scheduledAt and normalizes it to ISO', () => {
  const now = Date.parse('2026-12-25T08:00:00.000Z');
  const exactlyMinLead = new Date(now + SCHEDULE_LIMITS.minLeadMs).toISOString();
  assert.equal(validateTaskInput({ accountId: 'a', title: '定时', scheduledAt: exactlyMinLead }, { now }).scheduledAt, exactlyMinLead);
  assert.equal(
    validateTaskInput({ accountId: 'a', title: '带时区', scheduledAt: '2026-12-25T16:02:00+08:00' }, { now }).scheduledAt,
    '2026-12-25T08:02:00.000Z',
  );
  assert.equal(validateTaskInput({ accountId: 'a', title: '立即' }, { now }).scheduledAt, null);
  assert.equal(validateTaskInput({ accountId: 'a', title: '立即', scheduledAt: '' }, { now }).scheduledAt, null);
});

test('validateTaskInput rejects invalid, too-soon or too-far scheduledAt', () => {
  const now = Date.parse('2026-12-25T08:00:00.000Z');
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: 't', scheduledAt: new Date(now + SCHEDULE_LIMITS.minLeadMs - 1).toISOString() }, { now }),
    /至少需要晚于当前时间 1 分钟/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: 't', scheduledAt: new Date(now + 365 * 86_400_000 + 1).toISOString() }, { now }),
    /不能超过一年/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: 't', scheduledAt: 'not-a-date' }, { now }),
    /格式不正确/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: 't', scheduledAt: 123456789 }, { now }),
    /格式不正确/,
  );
  assert.throws(
    () => validateTaskInput({ accountId: 'a', title: 't', scheduledAt: new Date(now - 1).toISOString() }, { now }),
    /至少需要晚于当前时间 1 分钟/,
  );
});
