export const LIMITS = Object.freeze({
  title: 30,
  description: 1000,
  tags: 10,
  tagLength: 24,
  accountName: 30,
  accountNote: 120,
});

export const SCHEDULE_LIMITS = Object.freeze({
  minLeadMs: 60_000,
  maxAheadMs: 365 * 24 * 60 * 60 * 1000,
});

export class ValidationError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'ValidationError';
    this.code = 'VALIDATION_ERROR';
    this.status = 422;
    this.field = field;
  }
}

export const charLength = (value) => Array.from(String(value)).length;

/**
 * Accepts a string such as "旅行, #日常  vlog" or an array of tags.
 * Returns a clean, de-duplicated list without leading '#' characters.
 */
export function parseTags(input, { maxTags = LIMITS.tags } = {}) {
  let raw = [];
  if (Array.isArray(input)) {
    raw = input.flatMap((item) => String(item ?? '').split(/[\s,，、#＃]+/u));
  } else if (typeof input === 'string') {
    raw = input.split(/[\s,，、#＃]+/u);
  } else if (input !== undefined && input !== null) {
    throw new ValidationError('话题格式不正确', 'tags');
  }

  const seen = new Set();
  const tags = [];
  for (const item of raw) {
    const tag = item.replace(/^#+/, '').replace(/\u200b/g, '').trim();
    if (!tag) continue;
    if (seen.has(tag)) continue;
    if (charLength(tag) > LIMITS.tagLength) {
      throw new ValidationError(`单个话题不能超过 ${LIMITS.tagLength} 个字符：${tag}`, 'tags');
    }
    seen.add(tag);
    tags.push(tag);
  }
  if (tags.length > maxTags) {
    throw new ValidationError(`话题最多 ${maxTags} 个，当前 ${tags.length} 个`, 'tags');
  }
  return tags;
}

export function normalizePlatform(value, { fallback = DEFAULT_PLATFORM } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const platform = String(value).trim();
  if (!Object.prototype.hasOwnProperty.call(PLATFORMS, platform)) {
    throw new ValidationError('不支持的发布平台，请刷新页面后重新选择。', 'platform');
  }
  return platform;
}

export function normalizeContentType(value, { fallback = DEFAULT_CONTENT_TYPE } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const contentType = String(value).trim();
  if (!Object.prototype.hasOwnProperty.call(CONTENT_TYPES, contentType)) {
    throw new ValidationError('不支持的发布形式，请刷新页面后重新选择。', 'contentType');
  }
  return contentType;
}

export function validateAccountInput(input = {}) {
  const name = String(input.name ?? '').replace(/\s+/g, ' ').trim();
  const note = String(input.note ?? '').replace(/\s+/g, ' ').trim();
  if (!name) throw new ValidationError('请填写账号名称', 'name');
  if (charLength(name) > LIMITS.accountName) {
    throw new ValidationError(`账号名称不能超过 ${LIMITS.accountName} 个字符`, 'name');
  }
  if (charLength(note) > LIMITS.accountNote) {
    throw new ValidationError(`备注不能超过 ${LIMITS.accountNote} 个字符`, 'note');
  }
  const platform = normalizePlatform(input.platform);
  return { name, note, platform };
}

export function validateTaskInput(input = {}, { now = Date.now(), platform: explicitPlatform, imageCount } = {}) {
  const accountId = String(input.accountId ?? '').trim();
  if (!accountId) throw new ValidationError('请选择发布账号', 'accountId');
  const platform = normalizePlatform(explicitPlatform ?? input.platform ?? DEFAULT_PLATFORM);
  const platformMeta = PLATFORMS[platform];
  const contentType = normalizeContentType(input.contentType);
  const contentTypeMeta = CONTENT_TYPES[contentType];
  if (!(platformMeta.contentTypes ?? ['video']).includes(contentType)) {
    throw new ValidationError(`${platformMeta.name}不支持“${contentTypeMeta.name}”发布`, 'contentType');
  }

  let title = String(input.title ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!title) throw new ValidationError('请填写作品标题', 'title');
  if (charLength(title) > platformMeta.titleMax) {
    throw new ValidationError(`${platformMeta.name}的作品标题不能超过 ${platformMeta.titleMax} 个字符`, 'title');
  }

  const description = String(input.description ?? '').replace(/\r\n/g, '\n').trim();
  const descriptionLabel = contentType === 'article' ? '文章正文' : '作品简介';
  const copyMax = platformMeta.descriptionMax ?? LIMITS.description;
  if (charLength(description) > copyMax) {
    throw new ValidationError(`${descriptionLabel}不能超过 ${copyMax} 个字符`, 'description');
  }

  let tags = [];
  if (contentType === 'article') {
    const rawTags = Array.isArray(input.tags) ? input.tags.join(' ') : String(input.tags ?? '').trim();
    if (rawTags) {
      throw new ValidationError('微信公众号文章不支持话题，请清空话题后再提交。', 'tags');
    }
  } else {
    try {
      tags = parseTags(input.tags ?? '', { maxTags: platformMeta.tagsMax });
    } catch (error) {
      if (error instanceof ValidationError && error.field === 'tags' && error.message.startsWith('话题最多')) {
        throw new ValidationError(`${platformMeta.name}：${error.message}`, 'tags');
      }
      throw error;
    }
  }
  if (contentType !== 'article') {
    const tagsLine = tags.map((tag) => `#${tag}`).join(' ');
    const combined = description && tagsLine ? `${description}\n${tagsLine}` : description || tagsLine;
    if (charLength(combined) > LIMITS.description) {
      throw new ValidationError(`简介与话题合计不能超过 ${LIMITS.description} 个字符`, 'description');
    }
  }

  if (contentType === 'image_text') {
    const maxImages = platformMeta.imageMax ?? 18;
    if (!Number.isInteger(imageCount) || imageCount < 1 || imageCount > maxImages) {
      throw new ValidationError(`${platformMeta.name}图文笔记需要上传 1–${maxImages} 张图片`, 'images');
    }
  }
  if (contentType === 'article' && imageCount !== 1) {
    throw new ValidationError('微信公众号文章需要上传 1 张封面图片', 'images');
  }

  const mode = input.mode === undefined || input.mode === '' ? 'confirm' : String(input.mode);
  if (!['confirm', 'auto'].includes(mode)) {
    throw new ValidationError('发布模式只能是“确认后发布”或“自动发布”', 'mode');
  }

  let scheduledAt = null;
  const rawScheduledAt = input.scheduledAt;
  if (rawScheduledAt !== undefined && rawScheduledAt !== null && String(rawScheduledAt).trim() !== '') {
    if (typeof rawScheduledAt !== 'string') {
      throw new ValidationError('定时发布时间格式不正确', 'scheduledAt');
    }
    const parsed = Date.parse(rawScheduledAt.trim());
    if (!Number.isFinite(parsed)) {
      throw new ValidationError('定时发布时间格式不正确，请重新选择时间。', 'scheduledAt');
    }
    if (parsed < now + SCHEDULE_LIMITS.minLeadMs) {
      throw new ValidationError('定时发布时间至少需要晚于当前时间 1 分钟，请重新选择。', 'scheduledAt');
    }
    if (parsed > now + SCHEDULE_LIMITS.maxAheadMs) {
      throw new ValidationError('定时发布时间不能超过一年以后。', 'scheduledAt');
    }
    scheduledAt = new Date(parsed).toISOString();
  }

  return { accountId, title, description, tags, mode, scheduledAt, platform, contentType };
}

export function validateVideoMeta({ originalName, size }, { allowedExtensions, maxBytes }) {
  const name = String(originalName ?? '').trim();
  if (!name) throw new ValidationError('请选择视频文件', 'video');
  const ext = name.includes('.') ? `.${name.split('.').pop().toLowerCase()}` : '';
  if (!allowedExtensions.includes(ext)) {
    throw new ValidationError(`仅支持 ${allowedExtensions.join(' / ')} 格式的视频`, 'video');
  }
  if (!Number.isFinite(size) || size <= 0) {
    throw new ValidationError('视频文件为空，请重新选择', 'video');
  }
  if (size > maxBytes) {
    const maxMb = Math.round(maxBytes / 1024 / 1024);
    throw new ValidationError(`视频文件超过 ${maxMb} MB 的大小限制`, 'video');
  }
  return { extension: ext, originalName: name };
}

export function validateImageMeta({ originalName, size }, { allowedExtensions, maxBytes }) {
  const name = String(originalName ?? '').trim();
  if (!name) throw new ValidationError('请选择图片文件', 'images');
  const ext = name.includes('.') ? `.${name.split('.').pop().toLowerCase()}` : '';
  if (!allowedExtensions.includes(ext)) {
    throw new ValidationError(`仅支持 ${allowedExtensions.join(' / ')} 格式的图片`, 'images');
  }
  if (!Number.isFinite(size) || size <= 0) {
    throw new ValidationError('图片文件为空，请重新选择', 'images');
  }
  if (size > maxBytes) {
    const maxMb = Math.round(maxBytes / 1024 / 1024);
    throw new ValidationError(`单张图片超过 ${maxMb} MB 的大小限制`, 'images');
  }
  return { extension: ext, originalName: name };
}

import { CONTENT_TYPES, DEFAULT_CONTENT_TYPE, DEFAULT_PLATFORM, PLATFORMS } from './platforms.js';
