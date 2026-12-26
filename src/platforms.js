/**
 * Platform metadata shared by validation, API responses, the UI and drivers.
 * `titleMax` / `tagsMax` are enforced by validation for the selected account's
 * platform. Driver-side adaptations (e.g. WeChat short title) are documented in
 * each platform's notes.
 */
export const DEFAULT_PLATFORM = 'douyin';
export const DEFAULT_CONTENT_TYPE = 'video';

export const CONTENT_TYPES = Object.freeze({
  video: Object.freeze({
    id: 'video',
    name: '视频',
    description: '抖音、小红书、快手、微信视频号',
  }),
  image_text: Object.freeze({
    id: 'image_text',
    name: '图文笔记',
    description: '仅小红书 · 1–18 张图片',
  }),
  article: Object.freeze({
    id: 'article',
    name: '公众号文章',
    description: '仅微信公众号 · 标题 + 正文 + 封面',
  }),
});

export const PLATFORMS = Object.freeze({
  douyin: Object.freeze({
    id: 'douyin',
    name: '抖音',
    titleMax: 30,
    tagsMax: 10,
    contentTypes: ['video'],
    notes: ['标题最多 30 字', '简介与话题合计最多 1000 字'],
  }),
  xiaohongshu: Object.freeze({
    id: 'xiaohongshu',
    name: '小红书',
    titleMax: 20,
    tagsMax: 10,
    contentTypes: ['video', 'image_text'],
    imageMax: 18,
    notes: ['标题最多 20 字', '最多 10 个话题'],
  }),
  kuaishou: Object.freeze({
    id: 'kuaishou',
    name: '快手',
    titleMax: 30,
    tagsMax: 3,
    contentTypes: ['video'],
    notes: ['标题会写入视频描述首行', '最多使用 3 个话题'],
  }),
  wechat_channels: Object.freeze({
    id: 'wechat_channels',
    name: '微信视频号',
    titleMax: 30,
    tagsMax: 10,
    contentTypes: ['video'],
    notes: ['标题、简介和话题写入视频描述', '短标题会自动整理为 7–15 字'],
  }),
  wechat_official: Object.freeze({
    id: 'wechat_official',
    name: '微信公众号',
    titleMax: 64,
    tagsMax: 0,
    descriptionMax: 20000,
    contentTypes: ['article'],
    imageMax: 1,
    notes: ['文章标题最多 64 字', '正文为纯文本，另需 1 张封面图'],
  }),
});

export const PLATFORM_IDS = Object.freeze(Object.keys(PLATFORMS));
