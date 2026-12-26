import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import busboy from 'busboy';
import express from 'express';
import {
  LIMITS,
  SCHEDULE_LIMITS,
  ValidationError,
  validateAccountInput,
  validateTaskInput,
  validateVideoMeta,
  validateImageMeta,
  normalizeContentType,
} from './validation.js';
import { CONTENT_TYPES, DEFAULT_CONTENT_TYPE, DEFAULT_PLATFORM, PLATFORMS } from './platforms.js';
import { ACTIVE_TASK_STATUSES } from './store.js';

class HttpError extends Error {
  constructor(status, message, code = 'REQUEST_ERROR') {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

function publicTask(task, manager) {
  if (!task) return null;
  const { videoRelpath, screenshotRelpath, images = [], ...rest } = task;
  return {
    ...rest,
    contentType: task.contentType ?? DEFAULT_CONTENT_TYPE,
    images: images.map(({ relpath, ...image }) => image),
    hasScreenshot: Boolean(screenshotRelpath),
    screenshotUrl: screenshotRelpath
      ? `/api/tasks/${encodeURIComponent(task.id)}/screenshot?v=${encodeURIComponent(task.updatedAt)}`
      : null,
  };
}

function publicAccount(account, manager) {
  return { ...account, activity: manager.getActivity(account.id) };
}

function buildState({ store, manager, config }) {
  const accounts = store.listAccounts().map((account) => publicAccount(account, manager));
  const tasks = store.listTasks().map((task) => publicTask(task, manager));
  const metricsPosts = store.listPostMetrics();
  const metricsSyncStates = store.listMetricsSyncStates();

  const counts = {};
  for (const task of tasks) counts[task.status] = (counts[task.status] ?? 0) + 1;
  const active = tasks.filter((task) => ['queued', ...ACTIVE_TASK_STATUSES].includes(task.status)).length;

  return {
    app: {
      name: config.name,
      version: config.version,
      maxUploadMb: config.maxUploadMb,
      allowedVideoExtensions: config.allowedVideoExtensions,
      allowedImageExtensions: config.allowedImageExtensions,
      maxImageMb: config.maxImageMb,
      browserChannel: config.browserChannel ?? 'chromium',
      headless: config.headless,
      limits: LIMITS,
      contentTypes: CONTENT_TYPES,
      platforms: PLATFORMS,
      defaultPlatform: DEFAULT_PLATFORM,
      schedule: {
        minLeadMinutes: Math.round(SCHEDULE_LIMITS.minLeadMs / 60_000),
        maxAheadDays: Math.round(SCHEDULE_LIMITS.maxAheadMs / 86_400_000),
        missedGraceMinutes: Math.max(1, Math.round((config.missedScheduleGraceMs ?? 0) / 60_000)),
      },
    },
    accounts,
    tasks,
    metrics: {
      posts: metricsPosts,
      syncStates: metricsSyncStates,
      run: manager.getMetricsRun(),
    },
    stats: {
      accounts: accounts.length,
      connected: accounts.filter((account) => account.status === 'connected').length,
      total: tasks.length,
      active,
      awaitingConfirm: counts.awaiting_confirm ?? 0,
      scheduled: counts.scheduled ?? 0,
      published: counts.published ?? 0,
      failed: counts.failed ?? 0,
      canceled: counts.canceled ?? 0,
    },
    serverTime: new Date().toISOString(),
  };
}

/**
 * Minimal streaming multipart receiver. Fields are collected in memory (small),
 * the single video part is streamed to a temporary file inside the data directory.
 */
function receiveLegacyVideoUpload(req, config) {
  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = busboy({
        headers: req.headers,
        defParamCharset: 'utf8',
        limits: {
          fileSize: config.maxUploadBytes,
          files: 1,
          fields: 16,
          fieldSize: 64 * 1024,
          parts: 20,
        },
      });
    } catch (error) {
      reject(new HttpError(400, '上传请求格式不正确，请刷新页面后重试。', 'BAD_MULTIPART'));
      return;
    }

    const fields = {};
    let tempPath = null;
    let fileInfo = null;
    let writeStream = null;
    let fileDone = Promise.resolve();
    let settled = false;
    let size = 0;
    let tooLarge = false;
    let tooManyFields = false;

    const cleanupTemp = () => {
      if (tempPath) {
        try {
          fs.rmSync(tempPath, { force: true });
        } catch {
          // best effort
        }
      }
    };

    const fail = (error) => {
      if (settled) return;
      settled = true;
      try {
        writeStream?.destroy();
      } catch {
        // ignore
      }
      try {
        req.unpipe(bb);
      } catch {
        // ignore
      }
      cleanupTemp();
      reject(error);
    };

    bb.on('field', (name, value, info) => {
      if (info?.valueTruncated) {
        tooManyFields = true;
        return;
      }
      if (Object.prototype.hasOwnProperty.call(fields, name)) {
        fields[name] = `${fields[name]}\n${value}`;
      } else {
        fields[name] = value;
      }
    });

    bb.on('file', (name, stream, info) => {
      if (name !== 'video' || fileInfo) {
        stream.resume();
        return;
      }
      const originalName = info.filename || '';
      tempPath = path.join(config.uploadsDir, `.incoming-${randomUUID()}.part`);
      fileInfo = { originalName, mimeType: info.mimeType || '', tempPath };
      writeStream = fs.createWriteStream(tempPath);
      writeStream.on('error', (error) => fail(new HttpError(500, `保存视频文件失败：${error.message}`, 'UPLOAD_WRITE_FAILED')));
      stream.on('data', (chunk) => {
        size += chunk.length;
      });
      stream.on('limit', () => {
        tooLarge = true;
      });
      stream.on('error', (error) => fail(new HttpError(400, `接收视频文件失败：${error.message}`, 'UPLOAD_STREAM_ERROR')));
      fileDone = new Promise((resolveDone, rejectDone) => {
        writeStream.on('finish', resolveDone);
        writeStream.on('error', rejectDone);
      });
      stream.pipe(writeStream);
    });

    bb.on('filesLimit', () => fail(new HttpError(400, '一次只能上传一个视频文件。', 'TOO_MANY_FILES')));
    bb.on('fieldsLimit', () => fail(new HttpError(400, '表单字段过多。', 'TOO_MANY_FIELDS')));
    bb.on('partsLimit', () => fail(new HttpError(400, '上传内容包含过多分段。', 'TOO_MANY_PARTS')));
    bb.on('error', (error) => fail(new HttpError(400, `上传请求解析失败：${error.message}`, 'BAD_MULTIPART')));

    bb.on('close', () => {
      if (settled) return;
      void (async () => {
        try {
          await fileDone;
          if (tooManyFields) throw new HttpError(413, '表单字段内容过长。', 'FIELD_TOO_LARGE');
          if (tooLarge) {
            throw new HttpError(413, `视频文件超过 ${config.maxUploadMb} MB 的大小限制。`, 'FILE_TOO_LARGE');
          }
          if (!fileInfo) throw new ValidationError('请选择要发布的视频文件', 'video');
          if (!fields || Object.keys(fields).length === 0) throw new HttpError(400, '缺少表单信息。', 'BAD_REQUEST');
          settled = true;
          resolve({ fields, file: { ...fileInfo, size } });
        } catch (error) {
          fail(error);
        }
      })();
    });

    req.on('aborted', () => fail(new HttpError(400, '上传被中断，请重试。', 'UPLOAD_ABORTED')));
    req.on('error', (error) => fail(new HttpError(400, `上传连接出错：${error.message}`, 'UPLOAD_STREAM_ERROR')));
    req.pipe(bb);
  });
}

const MAX_UPLOAD_FILES = 18;

/**
 * Streaming multipart receiver for video tasks (one `video` file), Xiaohongshu
 * image-text tasks (`images` × 1–18) and WeChat official-account articles
 * (`images` × 1 cover). Every file is written to a unique temporary path first;
 * the route decides which media combination is valid for the chosen content type.
 */
function receiveTaskUpload(req, config) {
  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = busboy({
        headers: req.headers,
        defParamCharset: 'utf8',
        limits: {
          fileSize: Math.max(config.maxUploadBytes, config.maxImageBytes),
          files: MAX_UPLOAD_FILES,
          fields: 16,
          fieldSize: 64 * 1024,
          parts: 60,
        },
      });
    } catch {
      reject(new HttpError(400, '上传请求格式不正确，请刷新页面后重试。', 'BAD_MULTIPART'));
      return;
    }

    const fields = {};
    const files = [];
    const tempPaths = new Set();
    const writeStreams = [];
    const pendingWrites = [];
    let settled = false;
    let tooManyFields = false;

    const cleanupTemp = () => {
      for (const tempPath of tempPaths) {
        try {
          fs.rmSync(tempPath, { force: true });
        } catch {
          // best effort
        }
      }
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      for (const writeStream of writeStreams) {
        try {
          writeStream.destroy();
        } catch {
          // ignore
        }
      }
      try {
        req.unpipe(bb);
      } catch {
        // ignore
      }
      cleanupTemp();
      reject(error);
    };

    bb.on('field', (name, value, info) => {
      if (info?.valueTruncated) {
        tooManyFields = true;
        return;
      }
      if (Object.prototype.hasOwnProperty.call(fields, name)) fields[name] = `${fields[name]}\n${value}`;
      else fields[name] = value;
    });

    bb.on('file', (name, stream, info) => {
      if (name !== 'video' && name !== 'images') {
        stream.resume();
        return;
      }
      const originalName = info.filename || '';
      const tempPath = path.join(config.uploadsDir, `.incoming-${randomUUID()}.part`);
      const entry = {
        field: name,
        originalName,
        mimeType: info.mimeType || '',
        tempPath,
        size: 0,
        tooLarge: false,
      };
      files.push(entry);
      tempPaths.add(tempPath);
      const writeStream = fs.createWriteStream(tempPath);
      writeStreams.push(writeStream);
      writeStream.on('error', (error) => {
        fail(new HttpError(500, `保存上传文件失败：${error.message}`, 'UPLOAD_WRITE_FAILED'));
      });
      pendingWrites.push(
        new Promise((resolveDone) => {
          let done = false;
          const settle = () => {
            if (done) return;
            done = true;
            resolveDone();
          };
          writeStream.on('finish', settle);
          writeStream.on('close', settle);
        }),
      );
      const perFileLimit = name === 'video' ? config.maxUploadBytes : config.maxImageBytes;
      stream.on('data', (chunk) => {
        entry.size += chunk.length;
        if (!entry.tooLarge && entry.size > perFileLimit) {
          entry.tooLarge = true;
          try {
            stream.unpipe(writeStream);
          } catch {
            // ignore
          }
          writeStream.destroy();
          stream.resume();
        }
      });
      stream.on('limit', () => {
        entry.tooLarge = true;
      });
      stream.on('error', (error) => {
        fail(new HttpError(400, `接收上传文件失败：${error.message}`, 'UPLOAD_STREAM_ERROR'));
      });
      stream.pipe(writeStream);
    });

    bb.on('filesLimit', () => fail(new HttpError(400, '文件数量超过限制（最多 18 个文件）。', 'TOO_MANY_FILES')));
    bb.on('fieldsLimit', () => fail(new HttpError(400, '表单字段过多。', 'TOO_MANY_FIELDS')));
    bb.on('partsLimit', () => fail(new HttpError(400, '上传内容包含过多分段。', 'TOO_MANY_PARTS')));
    bb.on('error', (error) => fail(new HttpError(400, `上传请求解析失败：${error.message}`, 'BAD_MULTIPART')));

    bb.on('close', () => {
      if (settled) return;
      void (async () => {
        try {
          await Promise.all(pendingWrites);
          if (tooManyFields) throw new HttpError(413, '表单字段内容过长。', 'FIELD_TOO_LARGE');
          const tooLarge = files.find((file) => file.tooLarge);
          if (tooLarge) {
            throw new HttpError(
              413,
              tooLarge.field === 'video'
                ? `视频文件超过 ${config.maxUploadMb} MB 的大小限制。`
                : `单张图片超过 ${config.maxImageMb} MB 的大小限制。`,
              'FILE_TOO_LARGE',
            );
          }
          if (Object.keys(fields).length === 0) throw new HttpError(400, '缺少表单信息。', 'BAD_REQUEST');
          settled = true;
          resolve({ fields, files });
        } catch (error) {
          fail(error);
        }
      })();
    });

    req.on('aborted', () => fail(new HttpError(400, '上传被中断，请重试。', 'UPLOAD_ABORTED')));
    req.on('error', (error) => fail(new HttpError(400, `上传连接出错：${error.message}`, 'UPLOAD_STREAM_ERROR')));
    req.pipe(bb);
  });
}

export function createApp({ store, manager, config }) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    );
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Reject foreign Host and Origin values before reading request bodies.
  app.use((req, res, next) => {
    const host = req.get('host')?.toLowerCase();
    const origin = req.get('origin');
    if (!host || !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(host) ||
        (origin && origin !== 'http://' + host)) {
      return res.status(403).json({ error: { code: 'LOCAL_ONLY', message: '请从本机工作台访问。' } });
    }
    next();
  });

  app.use(express.json({ limit: '256kb' }));

  // State-changing API calls must carry a custom header. Browsers do not attach
  // this header on cross-site form posts, which blocks drive-by local CSRF.
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    // Keep both legacy headers for existing installations and open tabs.
    if (req.get('X-FlowDeck-Request') === '1' || req.get('X-DouFlow-Request') === '1') return next();
    return res.status(403).json({
      error: { code: 'CSRF_HEADER_REQUIRED', message: '缺少本地请求校验头 X-FlowDeck-Request。' },
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      name: config.name,
      version: config.version,
      time: new Date().toISOString(),
    });
  });

  app.get('/api/state', (_req, res) => {
    res.json(buildState({ store, manager, config }));
  });

  // ───────────────────────────── accounts ─────────────────────────────

  app.post('/api/accounts', (req, res) => {
    const input = validateAccountInput(req.body ?? {});
    const account = store.createAccount(input);
    res.status(201).json({ account: publicAccount(account, manager) });
  });

  app.patch('/api/accounts/:id', (req, res) => {
    const existing = store.getAccount(req.params.id);
    if (!existing) throw new HttpError(404, '账号不存在', 'ACCOUNT_NOT_FOUND');
    if (manager.getActivity(existing.id)) {
      throw new HttpError(409, '该账号正在执行操作，请稍后再修改。', 'ACCOUNT_BUSY');
    }
    const input = validateAccountInput({
      name: req.body?.name ?? existing.name,
      note: req.body?.note ?? existing.note,
      platform: existing.platform,
    });
    const account = store.updateAccount(existing.id, input);
    res.json({ account: publicAccount(account, manager) });
  });

  app.delete('/api/accounts/:id', (req, res) => {
    manager.deleteAccount(req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/accounts/:id/login', (req, res) => {
    res.status(202).json({ ok: true, ...manager.startLogin(req.params.id) });
  });

  app.post('/api/accounts/:id/check', (req, res) => {
    res.status(202).json({ ok: true, ...manager.startCheck(req.params.id) });
  });

  app.post('/api/accounts/:id/stop', (req, res) => {
    const account = store.getAccount(req.params.id);
    if (!account) throw new HttpError(404, '账号不存在', 'ACCOUNT_NOT_FOUND');
    const stopped = manager.stopAccountActivity(req.params.id);
    if (!stopped) throw new HttpError(409, '当前没有可停止的操作。', 'NO_ACTIVITY');
    res.json({ ok: true });
  });

  // ─────────────────────────────── tasks ──────────────────────────────

  app.post('/api/tasks', async (req, res) => {
    const parsed = await receiveTaskUpload(req, config);
    const { fields, files } = parsed;
    const renamedFiles = [];
    try {
      const contentType = normalizeContentType(fields.contentType ?? DEFAULT_CONTENT_TYPE);
      const videoFiles = files.filter((file) => file.field === 'video');
      const imageFiles = files.filter((file) => file.field === 'images');
      let videoMeta = null;
      let imageMetas = [];
      if (contentType === 'video') {
        if (imageFiles.length > 0) {
          throw new ValidationError('视频任务只能上传 1 个视频文件，不能包含图片。', 'video');
        }
        if (videoFiles.length !== 1) throw new ValidationError('请选择要发布的视频文件', 'video');
        videoMeta = validateVideoMeta(
          { originalName: videoFiles[0].originalName, size: videoFiles[0].size },
          { allowedExtensions: config.allowedVideoExtensions, maxBytes: config.maxUploadBytes },
        );
      } else {
        if (videoFiles.length > 0) {
          throw new ValidationError('图文笔记或公众号文章不能包含视频文件。', 'images');
        }
        imageMetas = imageFiles.map((image) =>
          validateImageMeta(
            { originalName: image.originalName, size: image.size },
            { allowedExtensions: config.allowedImageExtensions, maxBytes: config.maxImageBytes },
          ),
        );
      }
      let accountIds;
      const rawAccountIds = fields.accountIds;
      if (rawAccountIds !== undefined && String(rawAccountIds).trim() !== '') {
        try {
          accountIds = JSON.parse(rawAccountIds);
        } catch {
          throw new ValidationError('发布账号列表格式不正确，请刷新页面后重试。', 'accountId');
        }
        if (!Array.isArray(accountIds)) {
          throw new ValidationError('发布账号列表格式不正确，请刷新页面后重试。', 'accountId');
        }
        accountIds = [...new Set(accountIds.map((value) => String(value).trim()).filter(Boolean))];
      } else {
        const singleAccountId = String(fields.accountId ?? '').trim();
        accountIds = singleAccountId ? [singleAccountId] : [];
      }
      if (accountIds.length === 0) throw new ValidationError('请至少选择一个发布账号。', 'accountId');
      if (accountIds.length > 20) throw new ValidationError('一次最多选择 20 个发布账号。', 'accountId');

      const accounts = accountIds.map((accountId) => store.getAccount(accountId));
      if (accounts.some((account) => !account)) {
        throw new ValidationError('发布账号不存在，请刷新页面后重新选择。', 'accountId');
      }
      for (const account of accounts) {
        if (account.status === 'new') {
          throw new ValidationError(`账号「${account.name}」尚未登录，请先在“账号管理”完成扫码登录。`, 'accountId');
        }
        if (account.status === 'expired') {
          throw new ValidationError(`账号「${account.name}」登录已失效，请先在“账号管理”重新登录。`, 'accountId');
        }
      }

      // Validate the shared copy against every selected platform. The most
      // restrictive platform therefore wins (e.g. Xiaohongshu's 20-char title
      // when Douyin + Xiaohongshu are selected together).
      const now = Date.now();
      let input = null;
      for (const account of accounts) {
        const candidate = validateTaskInput(
          {
            accountId: account.id,
            title: fields.title,
            description: fields.description,
            tags: fields.tags,
            mode: fields.mode,
            scheduledAt: fields.scheduledAt,
            contentType,
          },
          { now, platform: account.platform, imageCount: imageFiles.length },
        );
        if (!input) input = candidate;
      }
      const isScheduled = Boolean(input.scheduledAt);
      if (!isScheduled) {
        const busyAccount = accounts.find((account) => manager.getActivity(account.id));
        if (busyAccount) {
          throw new HttpError(409, `账号「${busyAccount.name}」正在执行其他操作，请等待完成后再发布。`, 'ACCOUNT_BUSY');
        }
      }

      const groupId = randomUUID();
      let videoRelpath = '';
      let videoName = '';
      let videoSize = 0;
      let images = [];
      if (contentType === 'video') {
        const targetPath = path.join(config.uploadsDir, `${groupId}${videoMeta.extension}`);
        fs.renameSync(videoFiles[0].tempPath, targetPath);
        renamedFiles.push(targetPath);
        videoRelpath = `uploads/${groupId}${videoMeta.extension}`;
        videoName = path.basename(videoFiles[0].originalName).slice(0, 200);
        videoSize = videoFiles[0].size;
      } else {
        for (let index = 0; index < imageFiles.length; index += 1) {
          const file = imageFiles[index];
          const imageMeta = imageMetas[index];
          const filename = `${groupId}-${index + 1}${imageMeta.extension}`;
          const targetPath = path.join(config.uploadsDir, filename);
          fs.renameSync(file.tempPath, targetPath);
          renamedFiles.push(targetPath);
          images.push({
            relpath: `uploads/${filename}`,
            name: path.basename(file.originalName).slice(0, 200),
            size: file.size,
          });
        }
      }

      const tasks = [];
      try {
        for (const account of accounts) {
          const task = store.createTask({
            id: randomUUID(),
            accountId: account.id,
            platform: account.platform ?? DEFAULT_PLATFORM,
            title: input.title,
            description: input.description,
            tags: input.tags,
            mode: input.mode,
            contentType: input.contentType,
            images,
            videoRelpath,
            videoName,
            videoSize,
            scheduledAt: input.scheduledAt,
            status: isScheduled ? 'scheduled' : 'queued',
            message: isScheduled ? '已加入定时队列，到点自动开始。' : '已加入发布队列',
          });
          tasks.push(task);
        }
      } catch (error) {
        for (const task of tasks) {
          try {
            store.deleteTask(task.id);
          } catch {
            // best effort rollback of partially-created tasks
          }
        }
        throw error;
      }
      const savedLabel =
        contentType === 'video' ? '视频与文案' : contentType === 'image_text' ? '图片与文案' : '文章正文与封面';
      for (const task of tasks) {
        const account = accounts.find((item) => item.id === task.accountId);
        store.addLog(
          task.id,
          'info',
          `已保存${savedLabel}，平台：${PLATFORMS[account.platform ?? DEFAULT_PLATFORM]?.name ?? '未知'}；发布模式：${
            input.mode === 'auto' ? '全自动' : '确认后发布'
          }${isScheduled ? `；本地定时开始时间：${input.scheduledAt}` : ''}${
            tasks.length > 1 ? `；同组分发，共 ${tasks.length} 个账号` : ''
          }`,
        );
      }
      if (isScheduled) {
        manager.notifyScheduleChanged();
      } else {
        for (const task of tasks) manager.enqueue(task.id);
      }
      res.status(201).json({
        tasks: tasks.map((task) => publicTask(task, manager)),
        task: publicTask(tasks[0], manager),
        groupId,
      });
    } catch (error) {
      for (const filePath of renamedFiles) {
        try {
          fs.rmSync(filePath, { force: true });
        } catch {
          // best effort cleanup of renamed media
        }
      }
      throw error;
    } finally {
      // Whatever happened above, never leave temporary upload parts behind.
      for (const file of files) {
        try {
          fs.rmSync(file.tempPath, { force: true });
        } catch {
          // best effort cleanup
        }
      }
    }
  });

  app.get('/api/tasks/:id/logs', (req, res) => {
    const task = store.getTask(req.params.id);
    if (!task) throw new HttpError(404, '任务不存在', 'TASK_NOT_FOUND');
    res.json({ logs: store.listLogs(task.id, 200) });
  });

  app.get('/api/tasks/:id/screenshot', (req, res) => {
    const task = store.getTask(req.params.id);
    if (!task) throw new HttpError(404, '任务不存在', 'TASK_NOT_FOUND');
    if (!task.screenshotRelpath) throw new HttpError(404, '该任务没有失败截图', 'SCREENSHOT_NOT_FOUND');
    const absolute = path.resolve(config.dataDir, task.screenshotRelpath);
    const screenshotsRoot = path.resolve(config.screenshotsDir) + path.sep;
    if (!absolute.startsWith(screenshotsRoot) || !fs.existsSync(absolute)) {
      throw new HttpError(404, '失败截图不存在', 'SCREENSHOT_NOT_FOUND');
    }
    res.type('png').sendFile(absolute);
  });

  app.post('/api/tasks/:id/confirm', (req, res) => {
    const task = manager.confirmTask(req.params.id);
    res.json({ task: publicTask(task, manager) });
  });

  app.post('/api/tasks/:id/cancel', (req, res) => {
    const task = manager.cancelTask(req.params.id);
    res.json({ task: publicTask(task, manager) });
  });

  app.post('/api/tasks/:id/retry', (req, res) => {
    const task = manager.retryTask(req.params.id);
    res.json({ task: publicTask(task, manager) });
  });

  app.post('/api/tasks/:id/withdraw', (req, res) => {
    const task = manager.withdrawTask(req.params.id);
    res.status(202).json({ task: publicTask(task, manager) });
  });

  app.post('/api/metrics/sync', (req, res) => {
    const run = manager.startMetricsSync({
      accountId: req.body?.accountId ?? null,
      platform: req.body?.platform ?? null,
    });
    res.status(202).json({ run });
  });

  // ───────────────────────────── static UI ────────────────────────────

  app.use(
    express.static(config.publicDir, {
      index: 'index.html',
      etag: true,
      lastModified: true,
      maxAge: 0,
      setHeaders(res) {
        res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'API_NOT_FOUND', message: '接口不存在。' } });
  });

  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
      res.status(404).type('text/plain').send('404 — 页面不存在');
      return;
    }
    next();
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, _next) => {
    if (res.headersSent) return;
    let status = error?.status ?? error?.statusCode ?? 500;
    let code = error?.code ?? 'INTERNAL_ERROR';
    let message = error?.message || '服务器内部错误';
    let field = error?.field;

    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
      status = 400;
      code = 'INVALID_JSON';
      message = '请求体不是合法的 JSON。';
      field = undefined;
    } else if (!(error instanceof ValidationError) && !(error instanceof HttpError) && !error?.status) {
      console.error('[矩阵工坊] 未处理的服务器错误:', error);
      status = 500;
      code = 'INTERNAL_ERROR';
      message = '服务器内部错误，请查看启动终端中的日志。';
      field = undefined;
    }

    if (res.headersSent) return;
    res.status(status).json({ error: { code, message, ...(field ? { field } : {}) } });
  });

  return app;
}
