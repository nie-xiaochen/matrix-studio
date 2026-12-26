import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, ensureDataDirs } from '../src/config.js';
import { PublishManager } from '../src/manager.js';
import { Store } from '../src/store.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(condition, { timeout = 3000, interval = 15 } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await condition();
    if (value) return value;
    await sleep(interval);
  }
  throw new Error('Timed out waiting for condition');
}

function makeFakeDriver() {
  const driver = {
    mode: 'success',
    calls: [],
    async publishVideo({ task, videoPath, signal, onProgress, getTask }) {
      driver.calls.push(task.id);
      assert.equal(fs.existsSync(videoPath), true, 'video file should exist when the driver starts');
      onProgress({ status: 'preparing', message: '准备中', log: '准备中' });
      await sleep(10);
      if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      onProgress({ status: 'uploading', message: '上传中', log: '开始上传' });
      await sleep(10);
      onProgress({ status: 'editing', message: '填写中', log: '开始填写' });
      await sleep(10);
      if (driver.mode === 'fail') {
        throw Object.assign(new Error('测试失败：模拟上传失败'), { code: 'TEST_FAILURE', detail: 'fake detail' });
      }
      if (task.mode === 'confirm') {
        onProgress({ status: 'awaiting_confirm', message: '等待确认', log: '等待确认' });
        while (true) {
          if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
          const fresh = getTask();
          if (fresh?.status === 'publishing') break;
          if (fresh?.status === 'canceled') throw Object.assign(new Error('aborted'), { name: 'AbortError' });
          await sleep(15);
        }
      }
      onProgress({
        status: 'publishing',
        message: task.mode === 'auto' ? '全自动模式：正在提交发布…' : '发布中',
        log: task.mode === 'auto' ? '全自动模式：开始提交发布' : '开始发布',
      });
      await sleep(15);
      if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      return { resultUrl: 'https://creator.douyin.com/creator-micro/content/manage?test=1', viaManual: false };
    },
    async loginWithBrowser({ onMessage }) {
      onMessage('请扫码');
      await sleep(30);
      return { ok: true };
    },
    async checkLoginWithBrowser() {
      await sleep(10);
      return { loggedIn: true };
    },
  };
  return driver;
}

function setup(t, envOverrides = {}, { drivers = null, withdrawDrivers = null, metricsDrivers = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'douflow-manager-test-'));
  const config = loadConfig({
    dataDir: dir,
    env: {
      DOUFLOW_MAX_UPLOAD_MB: '10',
      DOUFLOW_SCHEDULER_INTERVAL_MS: '25',
      DOUFLOW_MISSED_SCHEDULE_GRACE_MS: '5000',
      ...envOverrides,
    },
  });
  ensureDataDirs(config);
  const store = new Store(config.dbPath);
  const driver = makeFakeDriver();
  const manager = new PublishManager({
    store,
    config,
    ...(drivers ? { drivers } : { driver }),
    ...(withdrawDrivers ? { withdrawDrivers } : {}),
    ...(metricsDrivers ? { metricsDrivers } : {}),
    logger: { warn() {}, error() {} },
  });
  t.after(() => {
    manager.shutdownAll();
    try {
      store.close();
    } catch {
      // already closed
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const account = store.createAccount({ name: '测试主号', note: '' });
  store.updateAccount(account.id, { status: 'connected' });
  const videoRelpath = 'uploads/fake.mp4';
  fs.writeFileSync(path.join(dir, videoRelpath), Buffer.from('not-a-real-video'));
  let counter = 0;
  function addTask(overrides = {}) {
    counter += 1;
    return store.createTask({
      accountId: account.id,
      title: `测试任务 ${counter}`,
      description: '简介',
      tags: ['测试'],
      mode: 'confirm',
      videoRelpath,
      videoName: 'fake.mp4',
      videoSize: 17,
      ...overrides,
    });
  }
  return { dir, config, store, driver, manager, account, addTask };
}

test('confirm mode waits for confirmation and then publishes', async (t) => {
  const { store, manager, account, addTask } = setup(t);
  const task = addTask({ mode: 'confirm' });
  manager.enqueue(task.id);
  await waitFor(() => store.getTask(task.id).status === 'awaiting_confirm');
  assert.equal(manager.confirmTask(task.id).status, 'publishing');
  const done = await waitFor(() => {
    const fresh = store.getTask(task.id);
    return fresh.status === 'published' ? fresh : null;
  });
  assert.match(done.resultUrl, /content\/manage/);
  assert.ok(done.publishedAt);
  assert.equal(done.error, null);
  assert.equal(store.getAccount(account.id).status, 'connected');
  const logs = store.listLogs(task.id).map((log) => log.message);
  assert.ok(logs.some((line) => line.includes('用户已确认发布')));
  assert.ok(logs.some((line) => line.includes('发布成功')));
  assert.throws(() => manager.confirmTask(task.id), /不在“待确认”状态/);
});

test('auto mode publishes without confirmation', async (t) => {
  const { store, manager, addTask } = setup(t);
  const task = addTask({ mode: 'auto' });
  manager.enqueue(task.id);
  const done = await waitFor(() => {
    const fresh = store.getTask(task.id);
    return fresh.status === 'published' ? fresh : null;
  });
  assert.ok(done.resultUrl);
  assert.throws(() => manager.confirmTask(task.id), /不在“待确认”状态/);
});

test('canceling while awaiting confirmation closes the flow as canceled', async (t) => {
  const { store, manager, account, addTask } = setup(t);
  const task = addTask();
  manager.enqueue(task.id);
  await waitFor(() => store.getTask(task.id).status === 'awaiting_confirm');
  manager.cancelTask(task.id);
  const done = await waitFor(() => {
    const fresh = store.getTask(task.id);
    return fresh.status === 'canceled' ? fresh : null;
  });
  assert.equal(done.message, '任务已取消');
  assert.equal(done.cancelRequested, false);
  assert.equal(manager.getActivity(account.id), null);
  assert.throws(() => manager.cancelTask(task.id), /已经结束/);
});

test('a failed task records its error and can be retried', async (t) => {
  const { store, manager, driver, addTask } = setup(t);
  const task = addTask({ mode: 'auto' });
  driver.mode = 'fail';
  manager.enqueue(task.id);
  const failed = await waitFor(() => {
    const fresh = store.getTask(task.id);
    return fresh.status === 'failed' ? fresh : null;
  });
  assert.match(failed.message, /测试失败/);
  assert.equal(failed.error, 'fake detail');
  driver.mode = 'success';
  assert.equal(manager.retryTask(task.id).status, 'queued');
  const done = await waitFor(() => {
    const fresh = store.getTask(task.id);
    return fresh.status === 'published' ? fresh : null;
  });
  assert.ok(done.resultUrl);
  assert.equal(driver.calls.filter((id) => id === task.id).length, 2);
});

test('one account cannot run two browser activities at once', async (t) => {
  const { store, manager, account, addTask } = setup(t);
  manager.startLogin(account.id);
  assert.throws(() => manager.startLogin(account.id), /正在登录/);
  const done = await waitFor(() => (manager.getActivity(account.id) === null ? store.getAccount(account.id) : null));
  assert.equal(done.status, 'connected');
  assert.equal(manager.getActivity(account.id), null);

  const first = addTask({ mode: 'confirm' });
  manager.enqueue(first.id);
  await waitFor(() => store.getTask(first.id).status === 'awaiting_confirm');
  const second = addTask();
  manager.enqueue(second.id);
  const secondFailed = await waitFor(() => {
    const fresh = store.getTask(second.id);
    return fresh.status === 'failed' ? fresh : null;
  });
  assert.match(secondFailed.message, /正在发布/);
  manager.cancelTask(first.id);
  await waitFor(() => store.getTask(first.id).status === 'canceled');
  await waitFor(() => manager.getActivity(account.id) === null);
  assert.equal(manager.retryTask(first.id).status, 'queued');
  await waitFor(() => store.getTask(first.id).status === 'awaiting_confirm');
  manager.cancelTask(first.id);
  await waitFor(() => store.getTask(first.id).status === 'canceled');
});

test('checking login updates account status and deleteAccount guards tasks', async (t) => {
  const { store, manager, driver, account, addTask } = setup(t);
  manager.startCheck(account.id);
  await waitFor(() => manager.getActivity(account.id) === null);
  assert.equal(store.getAccount(account.id).status, 'connected');

  driver.checkLoginWithBrowser = async () => ({ loggedIn: false });
  manager.startCheck(account.id);
  await waitFor(() => manager.getActivity(account.id) === null);
  assert.equal(store.getAccount(account.id).status, 'expired');
  assert.throws(() => manager.startLogin(account.id) && manager.startLogin(account.id), /正在登录/);
  await waitFor(() => manager.getActivity(account.id) === null);

  addTask();
  assert.throws(() => manager.deleteAccount(account.id), /已有 1 条发布记录/);
});

test('a scheduled task waits until its due time, then auto-publishes', async (t) => {
  const { store, manager, driver, addTask } = setup(t);
  const dueAt = Date.now() + 400;
  const task = addTask({
    mode: 'auto',
    status: 'scheduled',
    scheduledAt: new Date(dueAt).toISOString(),
    message: '已加入定时队列，到点自动开始。',
  });
  assert.equal(store.getTask(task.id).status, 'scheduled');
  manager.notifyScheduleChanged();
  await sleep(100);
  const before = store.getTask(task.id);
  assert.equal(before.status, 'scheduled', 'must not launch before the scheduled time');
  assert.equal(driver.calls.includes(task.id), false);

  const done = await waitFor(
    () => {
      const fresh = store.getTask(task.id);
      return fresh.status === 'published' ? fresh : null;
    },
    { timeout: 6000 },
  );
  assert.ok(Date.now() >= dueAt);
  assert.ok(done.publishedAt);
  assert.equal(driver.calls.filter((id) => id === task.id).length, 1);
  const messages = store.listLogs(task.id).map((log) => log.message);
  assert.ok(messages.some((line) => line.includes('已到计划发布时间')));
  assert.ok(messages.some((line) => line.includes('全自动模式')));
  assert.equal(store.listScheduledTasks().length, 0);
});

test('a scheduled task waits for a busy account, then runs after it becomes idle', async (t) => {
  const { store, manager, addTask } = setup(t);
  const first = addTask({ mode: 'confirm' });
  manager.enqueue(first.id);
  await waitFor(() => store.getTask(first.id).status === 'awaiting_confirm');

  const second = addTask({
    mode: 'auto',
    status: 'scheduled',
    scheduledAt: new Date(Date.now() + 120).toISOString(),
    message: '已加入定时队列，到点自动开始。',
  });
  manager.notifyScheduleChanged();
  const waiting = await waitFor(() => {
    const fresh = store.getTask(second.id);
    return fresh.message.includes('等待空闲') ? fresh : null;
  });
  assert.equal(waiting.status, 'scheduled');
  assert.equal(store.listLogs(second.id).filter((log) => log.message.includes('账号正忙')).length, 1);

  manager.cancelTask(first.id);
  await waitFor(() => store.getTask(first.id).status === 'canceled');
  const done = await waitFor(() => {
    const fresh = store.getTask(second.id);
    return fresh.status === 'published' ? fresh : null;
  });
  assert.ok(done.resultUrl);
});

test('a missed schedule fails outside the grace window and retries immediately', async (t) => {
  const { store, manager, addTask } = setup(t, { DOUFLOW_MISSED_SCHEDULE_GRACE_MS: '150' });
  const task = addTask({
    mode: 'auto',
    status: 'scheduled',
    scheduledAt: new Date(Date.now() - 1000).toISOString(),
    message: '已加入定时队列，到点自动开始。',
  });
  manager.notifyScheduleChanged();
  const failed = await waitFor(() => {
    const fresh = store.getTask(task.id);
    return fresh.status === 'failed' ? fresh : null;
  });
  assert.match(failed.message, /错过计划发布时间/);
  assert.match(failed.message, /不会|未自动执行/);
  assert.equal(failed.error, failed.message);
  assert.ok(failed.scheduledAt, 'original planned time stays visible for history');

  const retried = manager.retryTask(task.id);
  assert.equal(retried.status, 'queued');
  assert.equal(retried.scheduledAt, null, 'retry means run now, not at the old time');
  const done = await waitFor(() => {
    const fresh = store.getTask(task.id);
    return fresh.status === 'published' ? fresh : null;
  });
  assert.ok(done.publishedAt);
  const logs = store.listLogs(task.id).map((log) => log.message);
  assert.ok(logs.some((line) => line.includes('不保留原定时间')));
});

test('a scheduled task can be canceled before it starts, and never launches', async (t) => {
  const { store, manager, driver, addTask } = setup(t);
  const task = addTask({
    mode: 'auto',
    status: 'scheduled',
    scheduledAt: new Date(Date.now() + 60_000).toISOString(),
    message: '已加入定时队列，到点自动开始。',
  });
  const canceled = manager.cancelTask(task.id);
  assert.equal(canceled.status, 'canceled');
  assert.match(canceled.message, /定时任务已取消/);
  await sleep(80);
  assert.equal(store.getTask(task.id).status, 'canceled');
  assert.equal(driver.calls.includes(task.id), false);
  assert.equal(store.listScheduledTasks().length, 0);
});

test('a scheduled task fails at its due time when the account has expired', async (t) => {
  const { store, manager, account, addTask } = setup(t);
  store.updateAccount(account.id, { status: 'expired' });
  const task = addTask({
    mode: 'auto',
    status: 'scheduled',
    scheduledAt: new Date(Date.now() + 80).toISOString(),
    message: '已加入定时队列，到点自动开始。',
  });
  manager.notifyScheduleChanged();
  const failed = await waitFor(() => {
    const fresh = store.getTask(task.id);
    return fresh.status === 'failed' ? fresh : null;
  });
  assert.match(failed.message, /登录已失效/);
  assert.match(failed.message, /重试/);
});

test('manager dispatches login, check and publish to the driver of the account platform', async (t) => {
  const calls = [];
  const drivers = {};
  for (const platformId of ['douyin', 'xiaohongshu', 'kuaishou', 'wechat_channels']) {
    const fake = makeFakeDriver();
    drivers[platformId] = {
      publishVideo: (args) => {
        calls.push(`publish:${platformId}`);
        return fake.publishVideo(args);
      },
      loginWithBrowser: (args) => {
        calls.push(`login:${platformId}`);
        return fake.loginWithBrowser(args);
      },
      checkLoginWithBrowser: (args) => {
        calls.push(`check:${platformId}`);
        return fake.checkLoginWithBrowser(args);
      },
    };
  }
  const { dir, store, manager } = setup(t, {}, { drivers });

  const xhs = store.createAccount({ name: '红书号', note: '', platform: 'xiaohongshu' });
  store.updateAccount(xhs.id, { status: 'connected' });
  const ks = store.createAccount({ name: '快手号', note: '', platform: 'kuaishou' });
  manager.startLogin(ks.id);
  await waitFor(() => manager.getActivity(ks.id) === null);
  assert.equal(store.getAccount(ks.id).status, 'connected');
  assert.ok(calls.includes('login:kuaishou'));
  assert.equal(calls.includes('login:douyin'), false);

  manager.startCheck(xhs.id);
  await waitFor(() => manager.getActivity(xhs.id) === null);
  assert.equal(store.getAccount(xhs.id).status, 'connected');
  assert.ok(calls.includes('check:xiaohongshu'));

  const task = store.createTask({
    accountId: xhs.id,
    platform: 'xiaohongshu',
    title: '红书任务',
    description: '简介',
    tags: ['测试'],
    mode: 'auto',
    videoRelpath: 'uploads/fake.mp4',
    videoName: 'fake.mp4',
    videoSize: 17,
  });
  manager.enqueue(task.id);
  const done = await waitFor(() => {
    const fresh = store.getTask(task.id);
    return fresh.status === 'published' ? fresh : null;
  });
  assert.ok(done.resultUrl);
  assert.ok(calls.includes('publish:xiaohongshu'));
  assert.equal(calls.includes('publish:douyin'), false);
  assert.ok(fs.existsSync(path.join(dir, 'uploads', 'fake.mp4')));
});

test('manager dispatches image-text and article tasks to their content-specific driver methods', async (t) => {
  const calls = [];
  const contentDriver = {
    async publishImageText({ imagePaths }) {
      calls.push({ kind: 'image_text', count: imagePaths.length });
      for (const imagePath of imagePaths) assert.equal(fs.existsSync(imagePath), true);
      return { resultUrl: 'https://www.xiaohongshu.com/explore/test-note', viaManual: false };
    },
    async publishArticle({ coverPath }) {
      calls.push({ kind: 'article', cover: path.basename(coverPath) });
      assert.equal(fs.existsSync(coverPath), true);
      return { resultUrl: 'https://mp.weixin.qq.com/s/test-article', viaManual: false };
    },
  };
  const { dir, store, manager, account } = setup(t, {}, {
    drivers: { xiaohongshu: contentDriver, wechat_official: contentDriver },
  });
  // Remove the default Douyin account from this scenario by using new platform accounts.
  store.updateAccount(account.id, { name: '未使用抖音号' });

  const xhs = store.createAccount({ name: '图文小红书号', note: '', platform: 'xiaohongshu' });
  store.updateAccount(xhs.id, { status: 'connected' });
  fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
  const imageFiles = ['note-1.jpg', 'note-2.png'];
  for (const name of imageFiles) fs.writeFileSync(path.join(dir, 'uploads', name), Buffer.from('fake-image'));
  const note = store.createTask({
    accountId: xhs.id,
    platform: 'xiaohongshu',
    contentType: 'image_text',
    title: '小红书图文',
    description: '正文',
    tags: ['旅行'],
    mode: 'auto',
    videoRelpath: '',
    videoName: '',
    videoSize: 0,
    images: imageFiles.map((name) => ({ relpath: `uploads/${name}`, name, size: 10 })),
  });
  manager.enqueue(note.id);
  const publishedNote = await waitFor(() => {
    const fresh = store.getTask(note.id);
    return fresh.status === 'published' ? fresh : null;
  });
  assert.match(publishedNote.message, /小红书.*笔记/);
  assert.deepEqual(calls[0], { kind: 'image_text', count: 2 });

  const official = store.createAccount({ name: '微信公众号', note: '', platform: 'wechat_official' });
  store.updateAccount(official.id, { status: 'connected' });
  fs.writeFileSync(path.join(dir, 'uploads', 'cover.png'), Buffer.from('fake-cover'));
  const article = store.createTask({
    accountId: official.id,
    platform: 'wechat_official',
    contentType: 'article',
    title: '公众号文章',
    description: '文章正文',
    tags: [],
    mode: 'auto',
    videoRelpath: '',
    videoName: '',
    videoSize: 0,
    images: [{ relpath: 'uploads/cover.png', name: 'cover.png', size: 10 }],
  });
  manager.enqueue(article.id);
  const publishedArticle = await waitFor(() => {
    const fresh = store.getTask(article.id);
    return fresh.status === 'published' ? fresh : null;
  });
  assert.match(publishedArticle.message, /微信公众号.*文章/);
  assert.deepEqual(calls[1], { kind: 'article', cover: 'cover.png' });
});

test('published tasks can be withdrawn, and the local task record is removed after platform confirmation', async (t) => {
  const calls = [];
  const withdrawDrivers = {
    douyin: async ({ task, onProgress }) => {
      calls.push(task.id);
      onProgress({ message: '已找到作品，正在删除' });
      await sleep(30);
      return { resultUrl: 'https://creator.douyin.com/creator-micro/content/manage' };
    },
  };
  const { store, manager, account, addTask } = setup(t, {}, { withdrawDrivers });
  const task = addTask({ mode: 'auto' });
  assert.throws(() => manager.withdrawTask(task.id), /只有已发布的作品可以撤销/);
  manager.enqueue(task.id);
  await waitFor(() => store.getTask(task.id).status === 'published');

  const started = manager.withdrawTask(task.id);
  assert.equal(started.withdrawing, true);
  assert.equal(manager.getActivity(account.id).type, 'withdraw');
  assert.throws(() => manager.withdrawTask(task.id), /正在撤销中/);
  await waitFor(() => store.getTask(task.id) === null);
  assert.equal(calls.length, 1);
  assert.equal(manager.getActivity(account.id), null);
  assert.throws(() => manager.withdrawTask(task.id), /任务不存在/);
});

test('a failed withdraw records the error and can be retried', async (t) => {
  let attempts = 0;
  const withdrawDrivers = {
    douyin: async () => {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error('模拟撤销失败'), { code: 'WITHDRAW_TEST_FAILURE' });
      return { resultUrl: 'https://creator.douyin.com/creator-micro/content/manage' };
    },
  };
  const { store, manager, addTask } = setup(t, {}, { withdrawDrivers });
  const task = addTask({ mode: 'auto' });
  manager.enqueue(task.id);
  await waitFor(() => store.getTask(task.id).status === 'published');
  manager.withdrawTask(task.id);
  const failed = await waitFor(() => {
    const fresh = store.getTask(task.id);
    return !fresh.withdrawing && fresh.withdrawError ? fresh : null;
  });
  assert.match(failed.withdrawError, /模拟撤销失败/);
  assert.equal(failed.withdrawnAt, null);
  assert.equal(failed.status, 'published');
  assert.match(failed.message, /撤销失败/);
  manager.withdrawTask(task.id);
  await waitFor(() => store.getTask(task.id) === null);
  assert.equal(attempts, 2);
});

test('metrics sync runs connected accounts one by one and stores per-post metrics', async (t) => {
  const order = [];
  const metricsDrivers = {
    douyin: async ({ account }) => {
      order.push(account.id);
      await sleep(20);
      return {
        posts: [
          { postKey: 'dy-1', title: '抖音作品 1', likes: 12, comments: 1, favorites: 1, shares: 0, plays: 163 },
          { postKey: 'dy-2', title: '抖音作品 2', likes: 0, comments: 0, favorites: 0, shares: 0, plays: 5 },
        ],
      };
    },
    xiaohongshu: async ({ account }) => {
      order.push(account.id);
      await sleep(20);
      return { posts: [{ postKey: 'xhs-1', title: '小红书笔记', likes: 4, comments: 2, favorites: 3, shares: 1, plays: 20 }] };
    },
  };
  const { store, manager, account } = setup(t, {}, { metricsDrivers });
  const second = store.createAccount({ name: '指标测试小红书', platform: 'xiaohongshu' });
  store.updateAccount(second.id, { status: 'connected' });
  const run = manager.startMetricsSync();
  assert.equal(run.running, true);
  assert.equal(run.total, 2);
  assert.throws(() => manager.startMetricsSync(), /正在同步作品数据/);
  const finished = await waitFor(() => {
    const current = manager.getMetricsRun();
    return current && !current.running ? current : null;
  });
  assert.equal(finished.completed, 2);
  assert.equal(finished.total, 2);
  assert.deepEqual(order, [account.id, second.id]);
  const states = new Map(store.listMetricsSyncStates().map((state) => [state.accountId, state]));
  assert.equal(states.get(account.id).postCount, 2);
  assert.equal(states.get(account.id).error, null);
  assert.equal(states.get(second.id).postCount, 1);
  const posts = store.listPostMetrics();
  assert.equal(posts.length, 3);
  assert.equal(posts.filter((post) => post.platform === 'douyin').reduce((sum, post) => sum + post.likes, 0), 12);
  assert.equal(posts.find((post) => post.postKey === 'xhs-1').favorites, 3);
  assert.equal(manager.getActivity(account.id), null);
  assert.equal(manager.getActivity(second.id), null);
});

test('a failed metrics sync keeps previous data, records the error and can retry', async (t) => {
  let mode = 'ok';
  const metricsDrivers = {
    douyin: async () => {
      if (mode === 'fail') throw Object.assign(new Error('模拟指标同步失败'), { code: 'METRICS_TEST_FAILURE' });
      return { posts: [{ postKey: 'dy-1', title: '抖音作品', likes: mode === 'updated' ? 18 : 7 }] };
    },
  };
  const { store, manager, account } = setup(t, {}, { metricsDrivers });
  manager.startMetricsSync({ accountId: account.id });
  await waitFor(() => manager.getMetricsRun() && !manager.getMetricsRun().running);
  assert.equal(store.listPostMetrics()[0].likes, 7);
  mode = 'fail';
  manager.startMetricsSync({ accountId: account.id });
  await waitFor(() => manager.getMetricsRun() && !manager.getMetricsRun().running);
  const state = store.listMetricsSyncStates().find((item) => item.accountId === account.id);
  assert.match(state.error, /模拟指标同步失败/);
  assert.ok(state.syncedAt);
  assert.equal(store.listPostMetrics()[0].likes, 7, 'previous data must survive a failed refresh');
  mode = 'updated';
  manager.startMetricsSync({ accountId: account.id });
  await waitFor(() => manager.getMetricsRun() && !manager.getMetricsRun().running);
  assert.equal(store.listPostMetrics()[0].likes, 18);
  assert.equal(store.listMetricsSyncStates().find((item) => item.accountId === account.id).error, null);
});
