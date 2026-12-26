import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_CONTENT_TYPE, DEFAULT_PLATFORM } from './platforms.js';

export const ACCOUNT_STATUSES = ['new', 'connected', 'expired', 'unknown'];
export const ACTIVE_TASK_STATUSES = ['queued', 'preparing', 'uploading', 'editing', 'publishing'];
export const WAITING_TASK_STATUS = 'awaiting_confirm';
export const FINAL_TASK_STATUSES = ['published', 'failed', 'canceled'];
export const TASK_STATUSES = [
  'scheduled',
  'queued',
  'preparing',
  'uploading',
  'editing',
  'awaiting_confirm',
  'publishing',
  'published',
  'failed',
  'canceled',
];

const nowIso = () => new Date().toISOString();

const ACCOUNT_FIELDS = {
  name: 'name',
  note: 'note',
  status: 'status',
  platform: 'platform',
  lastError: 'last_error',
  lastCheckedAt: 'last_checked_at',
  updatedAt: 'updated_at',
};

const TASK_FIELDS = {
  title: 'title',
  description: 'description',
  tags: 'tags_json',
  mode: 'mode',
  contentType: 'content_type',
  images: 'images_json',
  videoRelpath: 'video_relpath',
  videoName: 'video_name',
  videoSize: 'video_size',
  platform: 'platform',
  status: 'status',
  message: 'message',
  error: 'error',
  resultUrl: 'result_url',
  screenshotRelpath: 'screenshot_relpath',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  publishedAt: 'published_at',
  confirmedAt: 'confirmed_at',
  cancelRequested: 'cancel_requested',
  scheduledAt: 'scheduled_at',
  withdrawnAt: 'withdrawn_at',
  withdrawError: 'withdraw_error',
  withdrawing: 'withdrawing',
};

function mapAccount(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    note: row.note,
    status: row.status,
    platform: row.platform ?? DEFAULT_PLATFORM,
    lastError: row.last_error,
    lastCheckedAt: row.last_checked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTask(row) {
  if (!row) return null;
  let tags = [];
  try {
    tags = JSON.parse(row.tags_json || '[]');
  } catch {
    tags = [];
  }
  let images = [];
  try {
    const parsedImages = JSON.parse(row.images_json || '[]');
    images = Array.isArray(parsedImages) ? parsedImages : [];
  } catch {
    images = [];
  }
  return {
    id: row.id,
    accountId: row.account_id,
    title: row.title,
    description: row.description,
    tags,
    mode: row.mode,
    contentType: row.content_type ?? DEFAULT_CONTENT_TYPE,
    images,
    platform: row.platform ?? DEFAULT_PLATFORM,
    videoRelpath: row.video_relpath,
    videoName: row.video_name,
    videoSize: row.video_size,
    status: row.status,
    message: row.message,
    error: row.error,
    resultUrl: row.result_url,
    screenshotRelpath: row.screenshot_relpath,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
    confirmedAt: row.confirmed_at,
    cancelRequested: Boolean(row.cancel_requested),
    scheduledAt: row.scheduled_at ?? null,
    withdrawnAt: row.withdrawn_at ?? null,
    withdrawError: row.withdraw_error ?? null,
    withdrawing: Boolean(row.withdrawing),
  };
}

function mapLog(row) {
  return {
    id: row.id,
    taskId: row.task_id,
    at: row.at,
    level: row.level,
    message: row.message,
  };
}

function parseJsonObject(value) {
  try {
    const parsed = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function mapPostMetric(row) {
  return {
    accountId: row.account_id,
    platform: row.platform,
    postKey: row.post_key,
    title: row.title,
    url: row.url ?? null,
    publishedAt: row.published_at ?? null,
    contentType: row.content_type ?? null,
    likes: row.likes ?? null,
    comments: row.comments ?? null,
    favorites: row.favorites ?? null,
    shares: row.shares ?? null,
    plays: row.plays ?? null,
    extra: parseJsonObject(row.extra_json),
    updatedAt: row.updated_at,
  };
}

function mapMetricsSync(row) {
  return {
    accountId: row.account_id,
    syncedAt: row.synced_at ?? null,
    error: row.error ?? null,
    postCount: Number(row.post_count ?? 0),
    updatedAt: row.updated_at,
  };
}

function buildUpdate(patch, fields, transform = {}) {
  const sets = [];
  const values = [];
  for (const [key, value] of Object.entries(patch)) {
    const column = fields[key];
    if (!column || value === undefined) continue;
    sets.push(`${column} = ?`);
    values.push(transform[key] ? transform[key](value) : value);
  }
  return { sets, values };
}

export class Store {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    if (dbPath !== ':memory:') {
      try {
        this.db.exec('PRAGMA journal_mode = WAL;');
      } catch {
        // WAL is an optimization; the store still works on filesystems without it.
      }
    }
    this.#migrate();
  }

  #migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'new',
        platform TEXT NOT NULL DEFAULT 'douyin',
        last_error TEXT,
        last_checked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
        platform TEXT NOT NULL DEFAULT 'douyin',
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]',
        mode TEXT NOT NULL DEFAULT 'confirm',
        content_type TEXT NOT NULL DEFAULT 'video',
        video_relpath TEXT NOT NULL,
        video_name TEXT NOT NULL,
        video_size INTEGER NOT NULL DEFAULT 0,
        images_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'queued',
        message TEXT NOT NULL DEFAULT '',
        error TEXT,
        result_url TEXT,
        screenshot_relpath TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        published_at TEXT,
        confirmed_at TEXT,
        cancel_requested INTEGER NOT NULL DEFAULT 0,
        scheduled_at TEXT,
        withdrawn_at TEXT,
        withdraw_error TEXT,
        withdrawing INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_account ON tasks(account_id);
      CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
      CREATE INDEX IF NOT EXISTS idx_tasks_created ON tasks(created_at DESC);

      CREATE TABLE IF NOT EXISTS task_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        at TEXT NOT NULL,
        level TEXT NOT NULL DEFAULT 'info',
        message TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_task_logs_task ON task_logs(task_id, id);

      CREATE TABLE IF NOT EXISTS post_metrics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        platform TEXT NOT NULL,
        post_key TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        url TEXT,
        published_at TEXT,
        content_type TEXT,
        likes INTEGER,
        comments INTEGER,
        favorites INTEGER,
        shares INTEGER,
        plays INTEGER,
        extra_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        UNIQUE(account_id, post_key)
      );

      CREATE INDEX IF NOT EXISTS idx_post_metrics_account ON post_metrics(account_id);
      CREATE INDEX IF NOT EXISTS idx_post_metrics_platform ON post_metrics(platform);

      CREATE TABLE IF NOT EXISTS metrics_sync (
        account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
        synced_at TEXT,
        error TEXT,
        post_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );
    `);

    // Existing installations created before local scheduling existed do not
    // have tasks.scheduled_at. CREATE TABLE IF NOT EXISTS will not add it.
    const taskColumns = this.db.prepare('PRAGMA table_info(tasks)').all();
    if (!taskColumns.some((column) => column.name === 'scheduled_at')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN scheduled_at TEXT');
    }
    if (!taskColumns.some((column) => column.name === 'platform')) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN platform TEXT NOT NULL DEFAULT 'douyin'");
    }
    if (!taskColumns.some((column) => column.name === 'content_type')) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN content_type TEXT NOT NULL DEFAULT 'video'");
    }
    if (!taskColumns.some((column) => column.name === 'images_json')) {
      this.db.exec("ALTER TABLE tasks ADD COLUMN images_json TEXT NOT NULL DEFAULT '[]'");
    }
    if (!taskColumns.some((column) => column.name === 'withdrawn_at')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN withdrawn_at TEXT');
    }
    if (!taskColumns.some((column) => column.name === 'withdraw_error')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN withdraw_error TEXT');
    }
    if (!taskColumns.some((column) => column.name === 'withdrawing')) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN withdrawing INTEGER NOT NULL DEFAULT 0');
    }
    const accountColumns = this.db.prepare('PRAGMA table_info(accounts)').all();
    if (!accountColumns.some((column) => column.name === 'platform')) {
      this.db.exec("ALTER TABLE accounts ADD COLUMN platform TEXT NOT NULL DEFAULT 'douyin'");
    }
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_scheduled ON tasks(status, scheduled_at)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_accounts_platform ON accounts(platform)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_platform ON tasks(platform)');
  }

  close() {
    this.db.close();
  }

  // ───────────────────────────── accounts ─────────────────────────────

  createAccount({ name, note = '', platform = DEFAULT_PLATFORM }) {
    const id = randomUUID();
    const at = nowIso();
    this.db
      .prepare(
        `INSERT INTO accounts (id, name, note, status, platform, created_at, updated_at)
         VALUES (?, ?, ?, 'new', ?, ?, ?)`,
      )
      .run(id, name, note, platform, at, at);
    return this.getAccount(id);
  }

  getAccount(id) {
    return mapAccount(this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id));
  }

  listAccounts() {
    return this.db.prepare('SELECT * FROM accounts ORDER BY created_at ASC, rowid ASC').all().map(mapAccount);
  }

  updateAccount(id, patch) {
    const { sets, values } = buildUpdate(patch, ACCOUNT_FIELDS);
    if (sets.length === 0) return this.getAccount(id);
    if (!('updatedAt' in patch)) {
      sets.push('updated_at = ?');
      values.push(nowIso());
    }
    this.db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
    return this.getAccount(id);
  }

  deleteAccount(id) {
    return this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id).changes > 0;
  }

  countTasksForAccount(accountId) {
    return Number(this.db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE account_id = ?').get(accountId).n);
  }

  // ─────────────────────────────── tasks ──────────────────────────────

  createTask({
    id = randomUUID(),
    accountId,
    title,
    description,
    tags,
    mode,
    videoRelpath,
    videoName,
    videoSize,
    contentType = DEFAULT_CONTENT_TYPE,
    images = [],
    platform = DEFAULT_PLATFORM,
    message = '已加入发布队列',
    status = 'queued',
    scheduledAt = null,
  }) {
    const at = nowIso();
    this.db
      .prepare(
         `INSERT INTO tasks
           (id, account_id, platform, content_type, title, description, tags_json, mode,
            video_relpath, video_name, video_size, images_json, status, message, created_at, updated_at, scheduled_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        accountId,
        platform,
        contentType,
        title,
        description,
        JSON.stringify(tags),
        mode,
        videoRelpath,
        videoName,
        videoSize,
        JSON.stringify(images),
        status,
        message,
        at,
        at,
        scheduledAt,
      );
    return this.getTask(id);
  }

  getTask(id) {
    return mapTask(this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
  }

  listTasks(limit = 200) {
    return this.db
      .prepare('SELECT * FROM tasks ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(limit)
      .map(mapTask);
  }

  listScheduledTasks() {
    return this.db
      .prepare("SELECT * FROM tasks WHERE status = 'scheduled' ORDER BY scheduled_at ASC, created_at ASC")
      .all()
      .map(mapTask);
  }

  updateTask(id, patch) {
    const { sets, values } = buildUpdate(patch, TASK_FIELDS, {
      tags: (value) => JSON.stringify(value),
      images: (value) => JSON.stringify(value),
      cancelRequested: (value) => (value ? 1 : 0),
      withdrawing: (value) => (value ? 1 : 0),
    });
    if (sets.length === 0) return this.getTask(id);
    if (!('updatedAt' in patch)) {
      sets.push('updated_at = ?');
      values.push(nowIso());
    }
    this.db.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
    return this.getTask(id);
  }

  deleteTask(id) {
    return this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id).changes > 0;
  }

  addLog(taskId, level, message) {
    this.db
      .prepare('INSERT INTO task_logs (task_id, at, level, message) VALUES (?, ?, ?, ?)')
      .run(taskId, nowIso(), level, String(message));
  }

  listLogs(taskId, limit = 200) {
    const rows = this.db
      .prepare(
        `SELECT * FROM (
           SELECT * FROM task_logs WHERE task_id = ? ORDER BY id DESC LIMIT ?
         ) ORDER BY id ASC`,
      )
      .all(taskId, limit);
    return rows.map(mapLog);
  }

  // ───────────────────────────── post metrics ─────────────────────────────

  replacePostMetrics(accountId, platform, posts, syncedAt = nowIso()) {
    const clean = [];
    const seen = new Set();
    for (const post of Array.isArray(posts) ? posts : []) {
      const postKey = String(post?.postKey ?? post?.key ?? '').trim();
      if (!postKey || seen.has(postKey)) continue;
      seen.add(postKey);
      const numeric = (value) => (value === null || value === undefined || value === '' ? null : Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : null);
      clean.push({
        postKey,
        title: String(post.title ?? '').trim() || '（无标题）',
        url: post.url ? String(post.url) : null,
        publishedAt: post.publishedAt ?? null,
        contentType: post.contentType ? String(post.contentType) : null,
        likes: numeric(post.likes),
        comments: numeric(post.comments),
        favorites: numeric(post.favorites),
        shares: numeric(post.shares),
        plays: numeric(post.plays),
        extra: post.extra && typeof post.extra === 'object' ? post.extra : {},
      });
    }
    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM post_metrics WHERE account_id = ?').run(accountId);
      const insert = this.db.prepare(
        `INSERT INTO post_metrics
           (account_id, platform, post_key, title, url, published_at, content_type,
            likes, comments, favorites, shares, plays, extra_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const post of clean) {
        insert.run(
          accountId,
          platform,
          post.postKey,
          post.title,
          post.url,
          post.publishedAt,
          post.contentType,
          post.likes,
          post.comments,
          post.favorites,
          post.shares,
          post.plays,
          JSON.stringify(post.extra),
          syncedAt,
        );
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return clean.length;
  }

  listPostMetrics() {
    return this.db
      .prepare('SELECT * FROM post_metrics ORDER BY platform ASC, updated_at DESC, published_at DESC, id ASC')
      .all()
      .map(mapPostMetric);
  }

  setMetricsSyncSuccess(accountId, { syncedAt = nowIso(), postCount = 0 } = {}) {
    this.db
      .prepare(
        `INSERT INTO metrics_sync (account_id, synced_at, error, post_count, updated_at)
         VALUES (?, ?, NULL, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           synced_at = excluded.synced_at,
           error = NULL,
           post_count = excluded.post_count,
           updated_at = excluded.updated_at`,
      )
      .run(accountId, syncedAt, Number(postCount) || 0, nowIso());
  }

  setMetricsSyncError(accountId, message) {
    this.db
      .prepare(
        `INSERT INTO metrics_sync (account_id, synced_at, error, post_count, updated_at)
         VALUES (?, NULL, ?, 0, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           error = excluded.error,
           updated_at = excluded.updated_at`,
      )
      .run(accountId, String(message || '同步失败'), nowIso());
  }

  listMetricsSyncStates() {
    return this.db.prepare('SELECT * FROM metrics_sync').all().map(mapMetricsSync);
  }

  /**
   * A task in an active state has no browser attached after a process restart.
   * Turn it into a retryable failure instead of leaving it "running" forever.
   * Future scheduled tasks are intentionally left alone so the manager's
   * scheduler can re-arm them (or fail them once their grace window is gone).
   */
  recoverInterruptedTasks() {
    const unfinishedStatuses = TASK_STATUSES.filter(
      (status) => !FINAL_TASK_STATUSES.includes(status) && status !== 'scheduled',
    );
    const rows = this.db
      .prepare(`SELECT * FROM tasks WHERE status IN (${unfinishedStatuses.map(() => '?').join(', ')})`)
      .all(...unfinishedStatuses);
    let count = 0;
    for (const row of rows) {
      this.updateTask(row.id, {
        status: 'failed',
        message: '本地服务重启，任务被中断；可点击“重试”重新执行',
        error: '服务重启导致任务中断',
        cancelRequested: false,
      });
      this.addLog(row.id, 'warn', '检测到本地服务重启，已将未完成任务标记为失败（可重试）');
      count += 1;
    }
    return count;
  }

  recoverInterruptedWithdrawals() {
    const rows = this.db.prepare('SELECT id FROM tasks WHERE withdrawing = 1').all();
    for (const row of rows) {
      this.updateTask(row.id, {
        withdrawing: false,
        withdrawError: '本地服务重启，撤销被中断；请先到平台核对作品状态，再决定是否重试。',
      });
      this.addLog(row.id, 'warn', '检测到本地服务重启时正在撤销：已清除撤销中状态，请核对平台作品是否仍存在。');
    }
    return rows.length;
  }
}
