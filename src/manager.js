import fs from 'node:fs';
import path from 'node:path';
import { PLATFORM_DRIVERS } from './platform-drivers.js';
import { DEFAULT_PLATFORM, PLATFORM_IDS, PLATFORMS } from './platforms.js';
import { isAbortLike } from './platform-kit.js';
import { ACTIVE_TASK_STATUSES, FINAL_TASK_STATUSES } from './store.js';
import { WITHDRAW_DRIVERS } from './withdraw-drivers.js';
import { METRICS_DRIVERS } from './metrics-drivers.js';

export class ManagerError extends Error {
  constructor(message, { status = 400, code = 'MANAGER_ERROR' } = {}) {
    super(message);
    this.name = 'ManagerError';
    this.status = status;
    this.code = code;
  }
}

const nowIso = () => new Date().toISOString();

const ACTIVITY_LABELS = {
  login: '登录',
  check: '检查登录状态',
  publish: '发布',
  withdraw: '撤销作品',
  metrics: '同步作品数据',
};

function shorten(value, max = 1000) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Owns browser activity (one activity per account at a time) and drives
 * the lifecycle of publishing tasks: queued → preparing → uploading → editing
 * → awaiting_confirm → publishing → published / failed / canceled.
 */
export class PublishManager {
  constructor({ store, config, driver = null, drivers = null, withdrawDrivers = null, metricsDrivers = null, logger = console }) {
    this.store = store;
    this.config = config;
    this.drivers =
      drivers ??
      (driver
        ? Object.fromEntries(PLATFORM_IDS.map((platformId) => [platformId, driver]))
        : PLATFORM_DRIVERS);
    this.logger = logger;
    this.withdrawDrivers = withdrawDrivers ?? WITHDRAW_DRIVERS;
    this.metricsDrivers = metricsDrivers ?? METRICS_DRIVERS;
    this.metricsRun = null;
    this.activities = new Map(); // accountId → activity
    this.taskActivities = new Map(); // taskId → activity
    this.runningTasks = new Set();
    this.recoveredTasks = this.store.recoverInterruptedTasks();
    this.recoveredWithdrawals = this.store.recoverInterruptedWithdrawals();
    this.schedulerStopped = false;
    const interval = Math.max(20, this.config.schedulerIntervalMs ?? 5_000);
    this.schedulerTimer = setInterval(() => this.#runSchedulerSafely(), interval);
    this.schedulerTimer.unref?.();
    // Pick up tasks that became due while the service was starting or restarting.
    this.notifyScheduleChanged();
  }

  notifyScheduleChanged() {
    if (this.schedulerStopped) return;
    setImmediate(() => this.#runSchedulerSafely());
  }

  #driverFor(account) {
    const platform = account?.platform ?? DEFAULT_PLATFORM;
    const driver = this.drivers[platform];
    if (!driver) {
      throw new ManagerError(`暂不支持发布平台：${platform}`, {
        status: 400,
        code: 'UNSUPPORTED_PLATFORM',
      });
    }
    return driver;
  }

  #runSchedulerSafely() {
    if (this.schedulerStopped) return;
    try {
      this.#processScheduledTasks();
    } catch (error) {
      this.logger.error?.('[矩阵工坊] 本地定时调度出错:', error);
    }
  }

  #failScheduledTask(task, message) {
    this.store.updateTask(task.id, {
      status: 'failed',
      message,
      error: message,
      cancelRequested: false,
    });
    this.store.addLog(task.id, 'error', message);
  }

  /**
   * Local scheduler: a scheduled task becomes an ordinary queued task only
   * when its due time is reached and the account is idle. "scheduled" itself
   * never launches a browser. A bounded grace window avoids surprising late
   * posts after sleep/shutdown while still tolerating short hiccups.
   */
  #processScheduledTasks() {
    if (this.schedulerStopped) return;
    const now = Date.now();
    const graceMs = this.config.missedScheduleGraceMs ?? 5 * 60_000;

    for (const task of this.store.listScheduledTasks()) {
      if (this.schedulerStopped) return;
      if (!task.scheduledAt) continue;
      const due = Date.parse(task.scheduledAt);
      if (!Number.isFinite(due) || due > now) continue;

      const overdue = now - due;
      if (overdue > graceMs) {
        const seconds = Math.max(1, Math.round(overdue / 1000));
        const waitText = seconds >= 60 ? `${Math.round(seconds / 60)} 分钟` : `${seconds} 秒`;
        const graceText =
          graceMs >= 60_000 ? `${Math.round(graceMs / 60_000)} 分钟` : graceMs >= 1_000 ? `${Math.round(graceMs / 1000)} 秒` : `${graceMs} 毫秒`;
        this.#failScheduledTask(
          task,
          `已错过计划发布时间 ${waitText}，超过可执行窗口（${graceText}）；为避免延迟误发，未自动执行。请确认后点击“重试”立即发布。`,
        );
        continue;
      }

      const account = this.store.getAccount(task.accountId);
      if (!account) {
        this.#failScheduledTask(task, '到达计划时间，但发布账号已不存在。');
        continue;
      }
      if (account.status === 'new') {
        this.#failScheduledTask(task, '到达计划时间，但账号尚未登录。请登录后在任务页点击“重试”。');
        continue;
      }
      if (account.status === 'expired') {
        this.#failScheduledTask(task, '到达计划时间，但账号登录已失效。请重新登录后在任务页点击“重试”。');
        continue;
      }

      if (this.activities.has(task.accountId) || this.runningTasks.has(task.id)) {
        const waitingMessage = '已到计划时间，账号正在执行其他操作，等待空闲后自动开始…';
        if (task.message !== waitingMessage) {
          this.store.updateTask(task.id, { message: waitingMessage });
          this.store.addLog(task.id, 'info', '到达计划时间，账号正忙，等待空闲后自动开始。');
        }
        continue;
      }

      this.store.updateTask(task.id, { status: 'queued', message: '已到计划时间，进入发布队列' });
      this.store.addLog(task.id, 'info', '已到计划发布时间，开始执行定时任务。');
      // Call #runTask synchronously so it takes the per-account activity lock
      // before another HTTP request can start a competing browser activity.
      this.enqueue(task.id, { now: true });
    }
  }

  profileDir(accountId) {
    return path.join(this.config.profilesDir, accountId);
  }

  screenshotRelpath(taskId) {
    return `screenshots/${taskId}.png`;
  }

  screenshotPath(taskId) {
    return path.join(this.config.screenshotsDir, `${taskId}.png`);
  }

  resolveStoredPath(relativeValue, { kind = '媒体文件', code = 'INVALID_MEDIA_PATH' } = {}) {
    const raw = String(relativeValue ?? '');
    if (!raw) {
      throw new ManagerError(`任务保存的${kind}路径不合法`, { status: 400, code });
    }
    const relative = raw.replaceAll('/', path.sep);
    const resolved = path.resolve(this.config.dataDir, relative);
    const uploadsRoot = path.resolve(this.config.uploadsDir) + path.sep;
    if (!resolved.startsWith(uploadsRoot)) {
      throw new ManagerError(`${kind}路径不合法`, { status: 400, code });
    }
    return resolved;
  }

  resolveVideoPath(task) {
    return this.resolveStoredPath(task.videoRelpath, { kind: '视频文件', code: 'INVALID_VIDEO_PATH' });
  }

  resolveImagePaths(task) {
    const images = Array.isArray(task.images) ? task.images : [];
    if (images.length === 0) {
      throw new ManagerError('任务没有保存图片文件，无法重试。', { status: 409, code: 'IMAGES_MISSING' });
    }
    return images.map((image) =>
      this.resolveStoredPath(image?.relpath, { kind: '图片文件', code: 'INVALID_IMAGE_PATH' }),
    );
  }

  getActivity(accountId) {
    const activity = this.activities.get(accountId);
    if (!activity) return null;
    return {
      type: activity.type,
      message: activity.message,
      taskId: activity.taskId ?? null,
      startedAt: activity.startedAt,
    };
  }

  #acquireActivity(accountId, type, { taskId = null } = {}) {
    const existing = this.activities.get(accountId);
    if (existing) {
      throw new ManagerError(`该账号正在${ACTIVITY_LABELS[existing.type] ?? '执行操作'}，请等待完成后再试。`, {
        status: 409,
        code: 'ACCOUNT_BUSY',
      });
    }
    const activity = {
      type,
      taskId,
      message: '正在准备…',
      startedAt: nowIso(),
      abort: new AbortController(),
    };
    this.activities.set(accountId, activity);
    if (taskId) this.taskActivities.set(taskId, activity);
    return activity;
  }

  #releaseActivity(accountId, activity) {
    if (!activity) return;
    if (this.activities.get(accountId) === activity) this.activities.delete(accountId);
    if (activity.taskId && this.taskActivities.get(activity.taskId) === activity) {
      this.taskActivities.delete(activity.taskId);
    }
  }

  #setActivityMessage(accountId, message) {
    const activity = this.activities.get(accountId);
    if (activity) activity.message = message;
  }

  // ───────────────────────────── accounts ─────────────────────────────

  startLogin(accountId) {
    const account = this.store.getAccount(accountId);
    if (!account) throw new ManagerError('账号不存在', { status: 404, code: 'ACCOUNT_NOT_FOUND' });
    const activity = this.#acquireActivity(accountId, 'login');
    activity.message = '正在启动登录窗口…';
    void this.#runLogin(accountId, activity);
    return { account: this.store.getAccount(accountId), activity: this.getActivity(accountId) };
  }

  async #runLogin(accountId, activity) {
    const { signal } = activity.abort;
    try {
      const account = this.store.getAccount(accountId);
      await this.#driverFor(account).loginWithBrowser({
        config: this.config,
        profileDir: this.profileDir(accountId),
        signal,
        onMessage: (message) => this.#setActivityMessage(accountId, message),
      });
      if (signal.aborted) throw Object.assign(new Error('操作已取消'), { name: 'AbortError' });
      this.store.updateAccount(accountId, {
        status: 'connected',
        lastError: null,
        lastCheckedAt: nowIso(),
      });
    } catch (error) {
      if (isAbortLike(error) || signal.aborted) {
        // Canceled by the user. Keep the previous account status.
      } else {
        const message = error?.message || '登录失败，请重试';
        this.store.updateAccount(accountId, { lastError: message });
        this.logger.warn?.('[矩阵工坊] 登录失败:', message, error?.code ? `(${error.code})` : '');
      }
    } finally {
      activity.message = '';
      this.#releaseActivity(accountId, activity);
      this.notifyScheduleChanged();
    }
  }

  startCheck(accountId) {
    const account = this.store.getAccount(accountId);
    if (!account) throw new ManagerError('账号不存在', { status: 404, code: 'ACCOUNT_NOT_FOUND' });
    if (account.status === 'new') {
      throw new ManagerError('该账号尚未登录，请先点击“扫码登录”。', { status: 409, code: 'NOT_LOGGED_IN' });
    }
    const activity = this.#acquireActivity(accountId, 'check');
    activity.message = '正在打开浏览器检查登录状态…';
    void this.#runCheck(accountId, activity);
    return { account: this.store.getAccount(accountId), activity: this.getActivity(accountId) };
  }

  async #runCheck(accountId, activity) {
    const { signal } = activity.abort;
    const checkedAt = nowIso();
    try {
      const account = this.store.getAccount(accountId);
      const result = await this.#driverFor(account).checkLoginWithBrowser({
        config: this.config,
        profileDir: this.profileDir(accountId),
        signal,
      });
      if (signal.aborted) throw Object.assign(new Error('操作已取消'), { name: 'AbortError' });
      if (result?.loggedIn) {
        this.store.updateAccount(accountId, {
          status: 'connected',
          lastError: null,
          lastCheckedAt: checkedAt,
        });
      } else if (result?.inconclusive) {
        this.store.updateAccount(accountId, {
          status: 'unknown',
          lastError: '未能在限定时间内确认登录状态，请重试或直接重新登录。',
          lastCheckedAt: checkedAt,
        });
      } else {
        this.store.updateAccount(accountId, {
          status: 'expired',
          lastError: '登录状态已失效，请重新扫码登录。',
          lastCheckedAt: checkedAt,
        });
      }
    } catch (error) {
      if (isAbortLike(error) || signal.aborted) {
        // Canceled by the user. Keep the previous account status.
      } else {
        const message = error?.message || '检查登录状态失败，请重试';
        this.store.updateAccount(accountId, {
          status: 'unknown',
          lastError: message,
          lastCheckedAt: checkedAt,
        });
        this.logger.warn?.('[矩阵工坊] 检查登录失败:', message);
      }
    } finally {
      activity.message = '';
      this.#releaseActivity(accountId, activity);
      this.notifyScheduleChanged();
    }
  }

  stopAccountActivity(accountId) {
    const activity = this.activities.get(accountId);
    if (!activity) return false;
    if (activity.type === 'publish') {
      throw new ManagerError('发布任务请在“任务记录”中取消，避免误中断。', {
        status: 409,
        code: 'PUBLISH_ACTIVITY',
      });
    }
    activity.message = '正在停止…';
    activity.abort.abort();
    return true;
  }

  deleteAccount(accountId) {
    const account = this.store.getAccount(accountId);
    if (!account) throw new ManagerError('账号不存在', { status: 404, code: 'ACCOUNT_NOT_FOUND' });
    if (this.activities.has(accountId)) {
      throw new ManagerError('该账号正在执行登录、检查或发布操作，请稍后再移除。', {
        status: 409,
        code: 'ACCOUNT_BUSY',
      });
    }
    const taskCount = this.store.countTasksForAccount(accountId);
    if (taskCount > 0) {
      throw new ManagerError(`该账号已有 ${taskCount} 条发布记录，为保留历史记录暂不能移除。`, {
        status: 409,
        code: 'ACCOUNT_HAS_TASKS',
      });
    }

    const profileDir = path.resolve(this.profileDir(accountId));
    const profilesRoot = path.resolve(this.config.profilesDir) + path.sep;
    if (!profileDir.startsWith(profilesRoot)) {
      throw new ManagerError('账号配置路径不合法，已拒绝移除。', { status: 400, code: 'INVALID_PROFILE_PATH' });
    }

    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch (error) {
      throw new ManagerError(`清除账号的本地浏览器资料失败：${shorten(error?.message, 160)}`, {
        status: 500,
        code: 'PROFILE_REMOVE_FAILED',
      });
    }
    this.store.deleteAccount(accountId);
    return true;
  }

  // ─────────────────────────────── tasks ──────────────────────────────

  enqueue(taskId, { now = false } = {}) {
    if (now) {
      void this.#runTask(taskId);
      return;
    }
    setImmediate(() => {
      void this.#runTask(taskId);
    });
  }

  #handleProgress(taskId, { status, message, log, logLevel } = {}) {
    const patch = {};
    if (status) patch.status = status;
    if (message !== undefined && message !== null) patch.message = message;
    if (Object.keys(patch).length > 0) this.store.updateTask(taskId, patch);
    if (log) this.store.addLog(taskId, logLevel || 'info', log);
    const activity = this.taskActivities.get(taskId);
    if (activity && message) activity.message = message;
  }

  async #runTask(taskId) {
    if (this.runningTasks.has(taskId)) return;
    let task = this.store.getTask(taskId);
    if (!task || task.status !== 'queued') return;

    this.runningTasks.add(taskId);
    let activity = null;
    let accountId = task.accountId;
    try {
      const account = this.store.getAccount(accountId);
      if (!account) throw new ManagerError('发布账号不存在或已被移除。', { status: 404, code: 'ACCOUNT_NOT_FOUND' });

      activity = this.#acquireActivity(accountId, 'publish', { taskId });
      activity.message = '正在准备发布…';

      if (account.status === 'new') {
        throw new ManagerError('账号尚未登录。请先到“账号管理”完成扫码登录，再重试任务。', {
          status: 409,
          code: 'NOT_LOGGED_IN',
        });
      }
      if (account.status === 'expired') {
        throw new ManagerError('账号登录已失效。请先到“账号管理”重新登录，再重试任务。', {
          status: 409,
          code: 'SESSION_EXPIRED',
        });
      }

      const screenshotPath = this.screenshotPath(taskId);
      fs.rmSync(screenshotPath, { force: true });
      const driver = this.#driverFor(account);
      const platformName = PLATFORMS[account.platform ?? DEFAULT_PLATFORM]?.name ?? '平台';
      const contentType = task.contentType ?? 'video';
      const common = {
        config: this.config,
        task,
        profileDir: this.profileDir(accountId),
        screenshotPath,
        signal: activity.abort.signal,
        getTask: () => this.store.getTask(taskId),
        onProgress: (update) => this.#handleProgress(taskId, update),
      };

      let result;
      if (contentType === 'video') {
        const videoPath = this.resolveVideoPath(task);
        result = await driver.publishVideo({ ...common, videoPath });
      } else if (contentType === 'image_text') {
        if (typeof driver.publishImageText !== 'function') {
          throw new ManagerError('当前平台驱动不支持图文笔记发布。', {
            status: 400,
            code: 'UNSUPPORTED_CONTENT_TYPE',
          });
        }
        const imagePaths = this.resolveImagePaths(task);
        result = await driver.publishImageText({ ...common, imagePaths });
      } else if (contentType === 'article') {
        if (typeof driver.publishArticle !== 'function') {
          throw new ManagerError('当前平台驱动不支持公众号文章发布。', {
            status: 400,
            code: 'UNSUPPORTED_CONTENT_TYPE',
          });
        }
        const imagePaths = this.resolveImagePaths(task);
        result = await driver.publishArticle({ ...common, coverPath: imagePaths[0], imagePaths });
      } else {
        throw new ManagerError(`不支持的任务类型：${contentType}`, {
          status: 400,
          code: 'UNSUPPORTED_CONTENT_TYPE',
        });
      }

      const fresh = this.store.getTask(taskId);
      if (fresh?.status === 'published') return;
      this.store.updateTask(taskId, {
        status: 'published',
        message: `发布成功，可在${platformName}查看${
          contentType === 'video' ? '作品' : contentType === 'image_text' ? '笔记' : '文章'
        }。`,
        error: null,
        resultUrl: result?.resultUrl ?? null,
        screenshotRelpath: null,
        publishedAt: nowIso(),
        cancelRequested: false,
      });
      this.store.addLog(
        taskId,
        'success',
        result?.viaManual
          ? `检测到你已在浏览器中发布成功，作品已发布。`
          : `发布成功，已检测到${platformName}发布成功页面。`,
      );
      this.store.updateAccount(accountId, {
        status: 'connected',
        lastError: null,
        lastCheckedAt: nowIso(),
      });
    } catch (error) {
      this.#handleTaskError(taskId, error, activity);
    } finally {
      if (activity) {
        activity.message = '';
        this.#releaseActivity(accountId, activity);
      }
      this.runningTasks.delete(taskId);
      this.notifyScheduleChanged();
    }
  }

  #handleTaskError(taskId, error, activity) {
    const fresh = this.store.getTask(taskId);
    if (!fresh) return;
    if (fresh.status === 'published') return;

    const aborted = isAbortLike(error) || Boolean(activity?.abort.signal.aborted) || fresh.cancelRequested;
    if (aborted) {
      this.store.updateTask(taskId, {
        status: 'canceled',
        message: '任务已取消',
        error: null,
        cancelRequested: false,
      });
      this.store.addLog(taskId, 'warn', '任务已取消，发布窗口已关闭。');
      return;
    }

    const code = error?.code || 'TASK_FAILED';
    const message = error?.message || '发布失败，请重试。';
    const detail = shorten(error?.detail || '', 4000);
    const screenshotPath = this.screenshotPath(taskId);
    let screenshotRelpath = null;
    if (fs.existsSync(screenshotPath)) screenshotRelpath = this.screenshotRelpath(taskId);

    if (code === 'SESSION_EXPIRED' || code === 'NOT_LOGGED_IN') {
      this.store.updateAccount(fresh.accountId, {
        status: 'expired',
        lastError: '登录已失效，请重新登录。',
        lastCheckedAt: nowIso(),
      });
    }

    this.store.updateTask(taskId, {
      status: 'failed',
      message,
      error: detail || message,
      screenshotRelpath,
      cancelRequested: false,
    });
    this.store.addLog(taskId, 'error', message);
    if (detail && detail !== message) {
      this.store.addLog(taskId, 'debug', `错误详情（${code}）：${shorten(detail, 1200)}`);
    }
  }

  confirmTask(taskId) {
    const task = this.store.getTask(taskId);
    if (!task) throw new ManagerError('任务不存在', { status: 404, code: 'TASK_NOT_FOUND' });
    if (task.status !== 'awaiting_confirm') {
      throw new ManagerError('该任务当前不在“待确认”状态，可能已经发布、失败或被取消。', {
        status: 409,
        code: 'TASK_NOT_AWAITING_CONFIRM',
      });
    }
    this.store.updateTask(taskId, {
      status: 'publishing',
      message: '已收到确认，正在提交发布…',
      confirmedAt: nowIso(),
    });
    this.store.addLog(taskId, 'info', '用户已确认发布，正在提交。');
    return this.store.getTask(taskId);
  }

  cancelTask(taskId) {
    const task = this.store.getTask(taskId);
    if (!task) throw new ManagerError('任务不存在', { status: 404, code: 'TASK_NOT_FOUND' });
    const cancelable = ['scheduled', ...ACTIVE_TASK_STATUSES, 'awaiting_confirm'];
    if (!cancelable.includes(task.status)) {
      throw new ManagerError('该任务已经结束，无法取消。', { status: 409, code: 'TASK_ALREADY_FINISHED' });
    }

    const activity = this.taskActivities.get(taskId);
    if (activity) {
      this.store.updateTask(taskId, { cancelRequested: true, message: '正在取消…' });
      activity.message = '正在取消…';
      this.store.addLog(taskId, 'warn', '用户请求取消任务，正在关闭发布窗口。');
      activity.abort.abort();
    } else {
      this.store.updateTask(taskId, {
        status: 'canceled',
        message: task.status === 'scheduled' ? '定时任务已取消，到点不会执行' : '任务已取消',
        error: null,
        cancelRequested: false,
      });
      this.store.addLog(
        taskId,
        'warn',
        task.status === 'scheduled' ? '用户取消了尚未开始的定时任务。' : '任务在排队阶段被取消。',
      );
    }
    return this.store.getTask(taskId);
  }

  retryTask(taskId) {
    const task = this.store.getTask(taskId);
    if (!task) throw new ManagerError('任务不存在', { status: 404, code: 'TASK_NOT_FOUND' });
    if (!FINAL_TASK_STATUSES.includes(task.status) || task.status === 'published') {
      throw new ManagerError('只有失败或已取消的任务可以重试。', { status: 409, code: 'TASK_NOT_RETRYABLE' });
    }
    if (this.activities.has(task.accountId)) {
      throw new ManagerError('该账号正在执行其他操作，请等待完成后再试。', {
        status: 409,
        code: 'ACCOUNT_BUSY',
      });
    }
    const account = this.store.getAccount(task.accountId);
    if (!account) throw new ManagerError('发布账号不存在。', { status: 404, code: 'ACCOUNT_NOT_FOUND' });
    if (account.status === 'new' || account.status === 'expired') {
      throw new ManagerError('账号尚未登录或登录已失效，请先到“账号管理”重新登录。', {
        status: 409,
        code: 'NOT_LOGGED_IN',
      });
    }

    const contentType = task.contentType ?? 'video';
    if (contentType === 'video') {
      let videoPath;
      try {
        videoPath = this.resolveVideoPath(task);
      } catch {
        throw new ManagerError('任务保存的视频路径不合法，无法重试。', { status: 409, code: 'INVALID_VIDEO_PATH' });
      }
      if (!fs.existsSync(videoPath)) {
        throw new ManagerError('要发布的视频文件已不存在（可能已被移动或删除），请重新创建发布任务。', {
          status: 409,
          code: 'VIDEO_MISSING',
        });
      }
    } else {
      let imagePaths;
      try {
        imagePaths = this.resolveImagePaths(task);
      } catch {
        throw new ManagerError('任务保存的图片路径不合法，无法重试。', { status: 409, code: 'INVALID_IMAGE_PATH' });
      }
      if (imagePaths.some((imagePath) => !fs.existsSync(imagePath))) {
        throw new ManagerError('要发布的图片文件已不存在（可能已被移动或删除），请重新创建发布任务。', {
          status: 409,
          code: 'IMAGES_MISSING',
        });
      }
    }

    fs.rmSync(this.screenshotPath(taskId), { force: true });
    const hadSchedule = Boolean(task.scheduledAt);
    this.store.updateTask(taskId, {
      status: 'queued',
      message: '已重新加入发布队列',
      error: null,
      resultUrl: null,
      screenshotRelpath: null,
      publishedAt: null,
      confirmedAt: null,
      cancelRequested: false,
      scheduledAt: null,
    });
    this.store.addLog(
      taskId,
      'info',
      hadSchedule ? '用户请求重试任务，立即重新加入发布队列（不保留原定时间）。' : '用户请求重试任务，重新加入发布队列。',
    );
    this.enqueue(taskId);
    return this.store.getTask(taskId);
  }

  getMetricsRun() {
    return this.metricsRun ? { ...this.metricsRun, scope: { ...(this.metricsRun.scope ?? {}) } } : null;
  }

  /**
   * Queue a read-only metrics refresh. A single batch runs accounts one at a
   * time so multiple Edge windows do not pile up and every account uses the
   * same one-activity-at-a-time lock as publishing.
   */
  startMetricsSync({ accountId = null, platform = null } = {}) {
    if (this.metricsRun?.running) {
      throw new ManagerError('正在同步作品数据，请等待本轮完成后再试。', { status: 409, code: 'METRICS_SYNC_RUNNING' });
    }
    let targets;
    if (accountId) {
      const account = this.store.getAccount(accountId);
      if (!account) throw new ManagerError('账号不存在。', { status: 404, code: 'ACCOUNT_NOT_FOUND' });
      if (account.status !== 'connected') {
        throw new ManagerError('账号尚未登录或登录已失效，请先重新登录后再同步数据。', {
          status: 409,
          code: 'NOT_LOGGED_IN',
        });
      }
      targets = [account];
    } else {
      targets = this.store
        .listAccounts()
        .filter((account) => account.status === 'connected' && (!platform || account.platform === platform));
      if (targets.length === 0) {
        throw new ManagerError(platform ? '该平台没有已连接的账号可以同步数据。' : '没有已连接的账号可以同步作品数据。', {
          status: 409,
          code: 'NO_CONNECTED_ACCOUNTS',
        });
      }
    }
    const run = {
      running: true,
      total: targets.length,
      completed: 0,
      currentAccountId: null,
      scope: accountId ? { accountId } : { platform: platform ?? null },
      startedAt: nowIso(),
      finishedAt: null,
    };
    this.metricsRun = run;
    setImmediate(() => {
      void this.#runMetricsBatch(
        targets.map((account) => account.id),
        run,
      );
    });
    return this.getMetricsRun();
  }

  async #runMetricsBatch(accountIds, run) {
    try {
      for (const accountId of accountIds) {
        if (this.schedulerStopped) break;
        run.currentAccountId = accountId;
        try {
          const account = this.store.getAccount(accountId);
          if (!account) throw new ManagerError('账号不存在。', { status: 404, code: 'ACCOUNT_NOT_FOUND' });
          if (account.status !== 'connected') {
            throw new ManagerError('账号尚未登录或登录已失效，请先重新登录后再同步数据。', {
              status: 409,
              code: 'NOT_LOGGED_IN',
            });
          }
          if (this.activities.has(accountId)) {
            throw new ManagerError('账号正在执行其他操作，本次未同步，请稍后再试。', {
              status: 409,
              code: 'ACCOUNT_BUSY',
            });
          }
          const activity = this.#acquireActivity(accountId, 'metrics');
          activity.message = '正在读取作品列表…';
          try {
            const driver = this.metricsDrivers[account.platform];
            if (typeof driver !== 'function') {
              throw new ManagerError('当前平台暂不支持同步作品数据。', { status: 400, code: 'METRICS_UNSUPPORTED' });
            }
            const result = await driver({
              config: this.config,
              account,
              profileDir: this.profileDir(accountId),
              signal: activity.abort.signal,
              onProgress: (update) => {
                if (update?.message) activity.message = String(update.message);
              },
            });
            const posts = Array.isArray(result?.posts) ? result.posts : [];
            const syncedAt = nowIso();
            this.store.replacePostMetrics(accountId, account.platform, posts, syncedAt);
            this.store.setMetricsSyncSuccess(accountId, { syncedAt, postCount: posts.length });
            this.store.updateAccount(accountId, { status: 'connected', lastError: null, lastCheckedAt: syncedAt });
          } finally {
            activity.message = '';
            this.#releaseActivity(accountId, activity);
          }
        } catch (error) {
          const interrupted = isAbortLike(error);
          const message = interrupted
            ? '数据同步被中断，请稍后重试。'
            : shorten(error?.message ?? '作品数据同步失败', 500);
          this.store.setMetricsSyncError(accountId, message);
          if (!interrupted && (error?.code === 'SESSION_EXPIRED' || error?.code === 'NOT_LOGGED_IN')) {
            this.store.updateAccount(accountId, {
              status: 'expired',
              lastError: '登录已失效，请重新登录。',
              lastCheckedAt: nowIso(),
            });
          }
          this.logger.warn?.(`[矩阵工坊] 同步 ${accountId} 作品数据失败：${message}`);
        } finally {
          run.completed += 1;
        }
      }
    } catch (error) {
      this.logger.error?.('[矩阵工坊] 作品数据同步批次异常:', error);
    } finally {
      run.currentAccountId = null;
      run.running = false;
      run.finishedAt = nowIso();
    }
  }

  withdrawTask(taskId) {
    const task = this.store.getTask(taskId);
    if (!task) throw new ManagerError('任务不存在', { status: 404, code: 'TASK_NOT_FOUND' });
    if (task.status !== 'published') {
      throw new ManagerError('只有已发布的作品可以撤销。', { status: 409, code: 'TASK_NOT_PUBLISHED' });
    }
    if (task.withdrawnAt) {
      throw new ManagerError('这件作品已经撤销过了。', { status: 409, code: 'ALREADY_WITHDRAWN' });
    }
    if (task.withdrawing) {
      throw new ManagerError('这件作品正在撤销中，请耐心等待。', { status: 409, code: 'WITHDRAW_IN_PROGRESS' });
    }
    const account = this.store.getAccount(task.accountId);
    if (!account) throw new ManagerError('发布账号不存在。', { status: 404, code: 'ACCOUNT_NOT_FOUND' });
    if (account.status === 'new' || account.status === 'expired') {
      throw new ManagerError('账号尚未登录或登录已失效，请先到“账号管理”重新登录。', {
        status: 409,
        code: 'NOT_LOGGED_IN',
      });
    }
    if (this.activities.has(task.accountId)) {
      throw new ManagerError('该账号正在执行其他操作，请等待完成后再撤销。', {
        status: 409,
        code: 'ACCOUNT_BUSY',
      });
    }
    const activity = this.#acquireActivity(task.accountId, 'withdraw', { taskId });
    activity.message = '正在打开平台作品管理页撤销…';
    this.store.updateTask(taskId, {
      withdrawing: true,
      withdrawError: null,
      message: '正在撤销作品…',
    });
    this.store.addLog(taskId, 'info', '用户请求撤销已发布作品，正在打开平台作品管理页。');
    setImmediate(() => {
      void this.#runWithdraw(taskId, activity);
    });
    return this.store.getTask(taskId);
  }

  async #runWithdraw(taskId, activity) {
    const { signal } = activity.abort;
    const accountId = this.store.getTask(taskId)?.accountId ?? null;
    try {
      const task = this.store.getTask(taskId);
      const account = accountId ? this.store.getAccount(accountId) : null;
      if (!task || !account) throw new ManagerError('任务或账号不存在。', { status: 404, code: 'NOT_FOUND' });
      const driver = this.withdrawDrivers[account.platform];
      if (typeof driver !== 'function') {
        throw new ManagerError('当前平台暂不支持自动撤销。', { status: 400, code: 'WITHDRAW_UNSUPPORTED' });
      }
      await driver({
        config: this.config,
        task,
        profileDir: this.profileDir(account.id),
        signal,
        onProgress: (update) => {
          if (update?.message) activity.message = String(update.message);
          if (update?.log) this.store.addLog(taskId, 'info', String(update.log));
        },
      });
      if (signal.aborted) throw Object.assign(new Error('操作已取消'), { name: 'AbortError' });
      // Once the platform confirms removal, drop the local task so it no
      // longer appears in the task list. This is what users expect after
      // clicking "撤销作品" and also avoids leaving a stale "published" card.
      this.store.deleteTask(taskId);
      this.store.updateAccount(accountId, {
        status: 'connected',
        lastError: null,
        lastCheckedAt: nowIso(),
      });
    } catch (error) {
      const fresh = this.store.getTask(taskId);
      const aborted = isAbortLike(error) || Boolean(signal.aborted) || !fresh;
      if (aborted) {
        if (fresh) {
          this.store.updateTask(taskId, {
            withdrawing: false,
            withdrawError: '撤销操作被中断；请先到平台确认作品当前状态，再决定是否重试。',
            message: '撤销未完成，请核对平台作品状态。',
          });
        }
        if (fresh) this.store.addLog(taskId, 'warn', '撤销操作被中断，请核对平台作品是否仍存在。');
      } else {
        const message = error?.message || '撤销失败，请稍后重试。';
        if (error?.code === 'SESSION_EXPIRED' || error?.code === 'NOT_LOGGED_IN') {
          this.store.updateAccount(accountId, {
            status: 'expired',
            lastError: '登录已失效，请重新登录。',
            lastCheckedAt: nowIso(),
          });
        }
        this.store.updateTask(taskId, {
          withdrawing: false,
          withdrawError: message,
          message: `撤销失败：${message}`,
        });
        this.store.addLog(taskId, 'error', `撤销失败：${message}`);
        const detail = error?.detail || error?.cause?.message;
        if (detail) this.store.addLog(taskId, 'debug', `撤销失败详情：${shorten(detail, 1800)}`);
      }
    } finally {
      activity.message = '';
      if (accountId) this.#releaseActivity(accountId, activity);
      this.notifyScheduleChanged();
    }
  }

  shutdownAll() {
    this.schedulerStopped = true;
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    for (const activity of this.activities.values()) {
      try {
        activity.abort.abort();
      } catch {
        // ignore during shutdown
      }
    }
  }
}
