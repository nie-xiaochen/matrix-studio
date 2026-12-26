import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.js';

function tempDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'douflow-store-test-'));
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

function taskInput(accountId, overrides = {}) {
  return {
    accountId,
    title: '测试标题',
    description: '测试简介',
    tags: ['旅行', '日常'],
    mode: 'confirm',
    videoRelpath: 'uploads/test.mp4',
    videoName: 'test.mp4',
    videoSize: 1234,
    ...overrides,
  };
}

test('accounts and tasks can be created, listed and updated', (t) => {
  const { store } = tempDb(t);
  const account = store.createAccount({ name: '主号', note: '测试' });
  assert.equal(account.status, 'new');
  assert.equal(account.platform, 'douyin');
  assert.equal(store.listAccounts().length, 1);

  const updated = store.updateAccount(account.id, { status: 'connected', lastCheckedAt: '2026-01-01T00:00:00.000Z' });
  assert.equal(updated.status, 'connected');
  assert.equal(updated.lastCheckedAt, '2026-01-01T00:00:00.000Z');

  const task = store.createTask(taskInput(account.id));
  assert.equal(task.status, 'queued');
  assert.equal(task.platform, 'douyin');
  assert.deepEqual(task.tags, ['旅行', '日常']);
  assert.equal(task.cancelRequested, false);
  assert.equal(store.listTasks().length, 1);
  assert.equal(store.countTasksForAccount(account.id), 1);

  const changed = store.updateTask(task.id, {
    status: 'published',
    tags: ['新话题'],
    cancelRequested: true,
    resultUrl: 'https://creator.douyin.com/creator-micro/content/manage',
  });
  assert.equal(changed.status, 'published');
  assert.deepEqual(changed.tags, ['新话题']);
  assert.equal(changed.cancelRequested, true);
  assert.match(changed.resultUrl, /content\/manage/);
});

test('account platform persists and tasks keep their platform snapshot', (t) => {
  const { store } = tempDb(t);
  const account = store.createAccount({ name: '红书号', note: '', platform: 'xiaohongshu' });
  assert.equal(account.platform, 'xiaohongshu');
  const task = store.createTask(taskInput(account.id, { platform: 'xiaohongshu' }));
  assert.equal(task.platform, 'xiaohongshu');
  assert.equal(store.getTask(task.id).platform, 'xiaohongshu');
  const updated = store.updateAccount(account.id, { name: '红书主号' });
  assert.equal(updated.platform, 'xiaohongshu');
});

test('image-text and article tasks persist contentType and image manifests', (t) => {
  const { store } = tempDb(t);
  const xhs = store.createAccount({ name: '红书号', note: '', platform: 'xiaohongshu' });
  const images = [
    { relpath: 'uploads/note-1.jpg', name: 'one.jpg', size: 111 },
    { relpath: 'uploads/note-2.png', name: 'two.png', size: 222 },
  ];
  const note = store.createTask({
    accountId: xhs.id,
    platform: 'xiaohongshu',
    contentType: 'image_text',
    title: '图文笔记',
    description: '正文',
    tags: ['旅行'],
    mode: 'confirm',
    videoRelpath: '',
    videoName: '',
    videoSize: 0,
    images,
  });
  assert.equal(note.contentType, 'image_text');
  assert.deepEqual(note.images, images);
  assert.equal(note.videoRelpath, '');
  const freshNote = store.getTask(note.id);
  assert.deepEqual(freshNote.images, images);

  const official = store.createAccount({ name: '公众号', note: '', platform: 'wechat_official' });
  const article = store.createTask({
    accountId: official.id,
    platform: 'wechat_official',
    contentType: 'article',
    title: '文章标题',
    description: '文章正文',
    tags: [],
    mode: 'auto',
    videoRelpath: '',
    videoName: '',
    videoSize: 0,
    images: [{ relpath: 'uploads/cover.jpg', name: 'cover.jpg', size: 333 }],
  });
  assert.equal(article.contentType, 'article');
  assert.equal(article.images[0].relpath, 'uploads/cover.jpg');
  assert.deepEqual(article.tags, []);
});

test('task logs are returned in chronological order with a limit', (t) => {
  const { store } = tempDb(t);
  const account = store.createAccount({ name: '主号', note: '' });
  const task = store.createTask(taskInput(account.id));
  for (let i = 0; i < 5; i += 1) store.addLog(task.id, i === 3 ? 'error' : 'info', `日志 ${i}`);
  const logs = store.listLogs(task.id);
  assert.equal(logs.length, 5);
  assert.deepEqual(logs.map((log) => log.message), ['日志 0', '日志 1', '日志 2', '日志 3', '日志 4']);
  assert.equal(logs[3].level, 'error');
  assert.deepEqual(store.listLogs(task.id, 2).map((log) => log.message), ['日志 3', '日志 4']);
});

test('an account with tasks cannot be deleted because of the foreign key', (t) => {
  const { store } = tempDb(t);
  const account = store.createAccount({ name: '主号', note: '' });
  store.createTask(taskInput(account.id));
  assert.throws(() => store.deleteAccount(account.id), /FOREIGN KEY/i);
  const empty = store.createAccount({ name: '备用号', note: '' });
  assert.equal(store.deleteAccount(empty.id), true);
  assert.equal(store.getAccount(empty.id), null);
});

test('recoverInterruptedTasks turns unfinished tasks into retryable failures', (t) => {
  const { store } = tempDb(t);
  const account = store.createAccount({ name: '主号', note: '' });
  store.updateAccount(account.id, { status: 'connected' });
  const statuses = [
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
  const ids = statuses.map((status) => {
    const task = store.createTask(
      taskInput(account.id, {
        title: `任务-${status}`,
        ...(status === 'scheduled'
          ? { status: 'scheduled', scheduledAt: '2026-12-26T00:00:00.000Z', message: '已加入定时队列，到点自动开始。' }
          : {}),
      }),
    );
    if (status !== 'scheduled') store.updateTask(task.id, { status });
    return { id: task.id, status };
  });
  const recovered = store.recoverInterruptedTasks();
  assert.equal(recovered, 6);
  for (const { id, status } of ids) {
    const task = store.getTask(id);
    if (status === 'published' || status === 'failed' || status === 'canceled' || status === 'scheduled') {
      assert.equal(task.status, status);
    } else {
      assert.equal(task.status, 'failed');
      assert.match(task.message, /本地服务重启/);
      assert.equal(task.error, '服务重启导致任务中断');
    }
  }
  assert.equal(store.recoverInterruptedTasks(), 0);
  const logs = store.listLogs(ids.find((item) => item.status === 'queued').id);
  assert.match(logs.at(-1).message, /重启/);
});

test('scheduled fields persist and listScheduledTasks returns only scheduled tasks in due order', (t) => {
  const { store } = tempDb(t);
  const account = store.createAccount({ name: '主号', note: '' });
  const later = store.createTask(
    taskInput(account.id, {
      title: '晚一点',
      status: 'scheduled',
      scheduledAt: '2026-12-27T00:00:00.000Z',
      message: '已加入定时队列，到点自动开始。',
    }),
  );
  const earlier = store.createTask(
    taskInput(account.id, {
      title: '早一点',
      status: 'scheduled',
      scheduledAt: '2026-12-26T00:00:00.000Z',
      message: '已加入定时队列，到点自动开始。',
    }),
  );
  store.createTask(taskInput(account.id, { title: '立即任务' }));

  assert.equal(later.status, 'scheduled');
  assert.equal(later.scheduledAt, '2026-12-27T00:00:00.000Z');
  assert.deepEqual(store.listScheduledTasks().map((task) => task.id), [earlier.id, later.id]);

  store.updateTask(earlier.id, { status: 'queued', message: '已到计划时间，进入发布队列' });
  assert.deepEqual(store.listScheduledTasks().map((task) => task.id), [later.id]);

  store.updateTask(later.id, { scheduledAt: null });
  assert.equal(store.getTask(later.id).scheduledAt, null);
});

test('opening a database created before scheduling existed adds tasks.scheduled_at', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'douflow-store-migrate-'));
  const dbPath = path.join(dir, 'old.sqlite');
  const oldDb = new DatabaseSync(dbPath);
  oldDb.exec(`
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new',
      last_error TEXT,
      last_checked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE tasks (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      mode TEXT NOT NULL DEFAULT 'confirm',
      video_relpath TEXT NOT NULL,
      video_name TEXT NOT NULL,
      video_size INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queued',
      message TEXT NOT NULL DEFAULT '',
      error TEXT,
      result_url TEXT,
      screenshot_relpath TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      published_at TEXT,
      confirmed_at TEXT,
      cancel_requested INTEGER NOT NULL DEFAULT 0
    );
  `);
  oldDb.close();

  let store;
  t.after(() => {
    try {
      store?.close();
    } catch {
      // already closed
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  store = new Store(dbPath);
  const columns = store.db.prepare('PRAGMA table_info(tasks)').all().map((column) => column.name);
  assert.ok(columns.includes('scheduled_at'));
  assert.ok(columns.includes('platform'));
  assert.ok(columns.includes('content_type'));
  assert.ok(columns.includes('images_json'));
  assert.ok(columns.includes('withdrawn_at'));
  assert.ok(columns.includes('withdraw_error'));
  assert.ok(columns.includes('withdrawing'));
  const accountColumns = store.db.prepare('PRAGMA table_info(accounts)').all().map((column) => column.name);
  assert.ok(accountColumns.includes('platform'));
  const account = store.createAccount({ name: '迁移后账号', note: '', platform: 'kuaishou' });
  assert.equal(account.platform, 'kuaishou');
  const task = store.createTask(
    taskInput(account.id, {
      status: 'scheduled',
      scheduledAt: '2026-12-30T01:02:03.000Z',
      platform: 'kuaishou',
    }),
  );
  assert.equal(store.getTask(task.id).scheduledAt, '2026-12-30T01:02:03.000Z');
  assert.equal(store.getTask(task.id).platform, 'kuaishou');
  assert.equal(store.getTask(task.id).contentType, 'video');
  assert.deepEqual(store.getTask(task.id).images, []);
  assert.equal(store.listScheduledTasks().length, 1);
});

test('recoverInterruptedWithdrawals clears a stuck withdrawing flag with a warning', (t) => {
  const { store } = tempDb(t);
  const account = store.createAccount({ name: '撤销恢复号', note: '' });
  const task = store.createTask(taskInput(account.id));
  store.updateTask(task.id, { status: 'published', withdrawing: true });
  assert.equal(store.getTask(task.id).withdrawing, true);
  assert.equal(store.recoverInterruptedWithdrawals(), 1);
  const recovered = store.getTask(task.id);
  assert.equal(recovered.withdrawing, false);
  assert.equal(recovered.withdrawnAt, null);
  assert.match(recovered.withdrawError, /本地服务重启/);
  assert.match(store.listLogs(task.id).at(-1).message, /正在撤销/);
});
