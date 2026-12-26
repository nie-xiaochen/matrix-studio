import {tileArtwork, reportPanels} from './overview.js';

/* 矩阵工坊 front-end — dependency-free ES module. */

// ───────────────────────────── icons & constants ─────────────────────────────

const svg = (content) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${content}</svg>`;

const ICONS = {
  collapse: svg('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16m7-11-3 3 3 3"/>'),
  search: svg('<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>'),
  moon: svg('<path d="M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z"/>'),
  folder: svg('<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2z"/><path d="M3 10h18"/>'),
  list: svg('<path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11"/>'),
  grid: svg('<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>'),
  users: svg('<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.7-3.4 3.4-5.4 7-5.4s6.3 2 7 5.4"/>'),
  film: svg('<rect x="3.5" y="5" width="17" height="14" rx="3.2"/><path d="m10 9.3 4.5 2.7-4.5 2.7V9.3Z" fill="currentColor" stroke="none"/>'),
  clipboard: svg('<path d="M7 4.5h10a2 2 0 0 1 2 2v13H5v-13a2 2 0 0 1 2-2Z"/><path d="M9 2.8h6v3.4H9z"/><path d="M8.7 11h6.6M8.7 15.2h4.4"/>'),
  shield: svg('<path d="M12 3.2 19 6v5.5c0 4.3-2.9 7.5-7 9.3-4.1-1.8-7-5-7-9.3V6l7-2.8Z"/><path d="m9 12 2.1 2.1L15.2 10"/>'),
  check: svg('<path d="m5 12.5 4.3 4.3L19 7.2"/>'),
  upload: svg('<path d="M12 16V4.5"/><path d="m7 9 5-5 5 5"/><path d="M5 19.5h14"/>'),
  alert: svg('<path d="M12 4 21 20H3L12 4Z"/><path d="M12 9.6v4.6"/><circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none"/>'),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>'),
  send: svg('<path d="m21 3-7.5 18-3.2-7.3L3 10.5 21 3Z"/><path d="m10.3 13.7 4.4-4.5"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  refresh: svg('<path d="M20 11a8 8 0 0 0-14.7-3.7L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14.7 3.7L20 15"/><path d="M20 20v-5h-5"/>'),
  trash: svg('<path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7"/><path d="M10 11v5M14 11v5"/>'),
  x: svg('<path d="m6 6 12 12M18 6 6 18"/>'),
  play: svg('<path d="M8 5.2v13.6L19 12 8 5.2Z" fill="currentColor" stroke="none"/>'),
  external: svg('<path d="M14 4h6v6"/><path d="m20 4-9 9"/><path d="M18.5 13.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V7A1.5 1.5 0 0 1 5 5.5h5.5"/>'),
  chart: svg('<path d="M4 20V11M10 20V4M16 20v-7M22 20H2"/>'),
  sparkle: svg('<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/>'),
  arrow: svg('<path d="M5 12h14m-6-6 6 6-6 6"/>'),
  next: svg('<path d="m9 6 6 6-6 6"/>'),
  calendar: svg('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 14h1m3 0h1m3 0h1M8 17h1m3 0h1"/>'),
  image: svg('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m5 20 9-9 7 7"/>'),
};

const icon = (name) => ICONS[name] ?? '';

const ROUTES = {
  dashboard: { title: '工作台' },
  accounts: { title: '账号管理', subtitle: '按平台添加账号，或查看已有账号的登录状态。' },
  logins: { title: '账号登录信息', subtitle: '扫码登录、检查状态或移除本地账号。' },
  'account-create': { title: '创建账号', subtitle: '添加本地账号后，在账号卡片上点击「扫码登录」。' },
  publish: { title: '新建发布', subtitle: '每个账号对应一条任务，可选自动或确认后发布。' },
  preview: { title: '发布预览', subtitle: '核对目标账号和排版。预览不会提交发布。' },
  guide: { title: '使用指导', subtitle: '从连接第一个账号到查看作品数据。' },
  tasks: { title: '任务记录', subtitle: '按平台和状态筛选任务，查看发布进度与执行日志。' },
  metrics: { title: '作品数据', subtitle: '按平台查看已同步的作品及互动数据。' },
};

const TASK_STATUS = {
  scheduled: { label: '已定时', cls: 'blue' },
  queued: { label: '排队中', cls: 'blue' },
  preparing: { label: '准备浏览器', cls: 'teal busy' },
  uploading: { label: '上传中', cls: 'teal busy' },
  editing: { label: '填写内容', cls: 'teal busy' },
  awaiting_confirm: { label: '待确认', cls: 'amber' },
  publishing: { label: '发布中', cls: 'teal busy' },
  published: { label: '已发布', cls: 'green' },
  failed: { label: '失败', cls: 'red' },
  canceled: { label: '已取消', cls: '' },
};

const ACCOUNT_STATUS = {
  new: { label: '未登录', cls: '' },
  connected: { label: '已连接', cls: 'green' },
  expired: { label: '登录已失效', cls: 'red' },
  unknown: { label: '状态未知', cls: 'amber' },
};

const ACTIVITY = {
  login: { label: '登录中', cls: 'teal busy' },
  check: { label: '检查中', cls: 'teal busy' },
  publish: { label: '发布中', cls: 'teal busy' },
  withdraw: { label: '撤销中', cls: 'red busy' },
  metrics: { label: '同步数据', cls: 'teal busy' },
};

const ACTIVE_TASK_STATUSES = ['queued', 'preparing', 'uploading', 'editing', 'publishing'];
const CANCELLABLE_TASK_STATUSES = ['scheduled', ...ACTIVE_TASK_STATUSES, 'awaiting_confirm'];

const FILTERS = [
  { key: 'all', label: '全部', match: () => true },
  { key: 'scheduled', label: '已定时', match: (task) => task.status === 'scheduled' },
  { key: 'awaiting_confirm', label: '待确认', match: (task) => task.status === 'awaiting_confirm' },
  { key: 'active', label: '进行中', match: (task) => ACTIVE_TASK_STATUSES.includes(task.status) },
  { key: 'published', label: '已发布', match: (task) => task.status === 'published' },
  { key: 'failed', label: '失败', match: (task) => task.status === 'failed' },
  { key: 'canceled', label: '已取消', match: (task) => task.status === 'canceled' },
];

// ───────────────────────────── helpers ──────────────────────────────────────

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ESC_MAP[char]);
const charLength = (value) => Array.from(String(value ?? '')).length;

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function parseTagsClient(raw) {
  const seen = new Set();
  const result = [];
  for (const piece of String(raw ?? '').split(/[\s,，、#＃]+/u)) {
    const tag = piece.replace(/\u200b/g, '').trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
  }
  return result;
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDateTime(value) {
  const date = parseDate(value);
  if (!date) return '—';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatRelative(value) {
  const date = parseDate(value);
  if (!date) return '—';
  const diff = Date.now() - date.getTime();
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return formatDateTime(value);
}

function formatLogTime(value) {
  const date = parseDate(value);
  if (!date) return '—';
  return date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatAbsolute(value) {
  const date = parseDate(value);
  if (!date) return '';
  return date.toLocaleString('zh-CN', { hour12: false });
}

function toLocalDatetimeInput(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function minScheduledLocalValue() {
  const leadMs = (ui.state?.app?.schedule?.minLeadMinutes ?? 1) * 60_000;
  return toLocalDatetimeInput(new Date(Math.ceil((Date.now() + leadMs) / 60_000) * 60_000));
}

function defaultScheduledLocalValue() {
  const leadMs = Math.max(10 * 60_000, (ui.state?.app?.schedule?.minLeadMinutes ?? 1) * 60_000);
  return toLocalDatetimeInput(new Date(Math.ceil((Date.now() + leadMs) / 60_000) * 60_000));
}

function formatScheduledDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function accountLabel(account) {
  return account?.name?.trim() || '发布账号';
}

function platformMetaFor(platformId) {
  return ui.state?.app?.platforms?.[platformId] ?? null;
}

function platformNameOf(platformId) {
  return platformMetaFor(platformId)?.name ?? '平台';
}

// Small platform identifiers are local so the dashboard also works offline.
const platformSymbols = {
  douyin: svg('<path stroke-width="3.6" d="M14 4v12a4 4 0 1 1-4-4m4-8q1 5 6 5"/>'),
  xiaohongshu: '小红书',
  kuaishou: svg('<circle cx="8" cy="6" r="3"/><circle cx="16" cy="6" r="3"/><rect x="4" y="11" width="16" height="10" rx="3"/><path d="m10 14 4 2-4 2z" fill="currentColor"/>'),
  wechat_channels: svg('<g stroke-width="2.7"><path d="M12 8C5-3-3 12 9 14m6-4c12 2 4 17-3 6m0 0C5 27-3 12 9 10m6 4c12-2 4-17-3-6"/></g>'),
  wechat_official: svg('<path d="M4 18a9 9 0 1 1 16 0M8 16a5 5 0 1 1 8 0"/><circle cx="12" cy="14" r="1" fill="currentColor"/>'),
};

function platformMark(id) {
  return `<span class="platform-mark mark-${esc(id)}" aria-hidden="true">${platformSymbols[id] || icon('grid')}</span>`;
}

function platformList(manage = false) {
  const { accounts, app } = ui.state;
  return Object.values(app.platforms).map(({ id, name, contentTypes }) => {
    const local = accounts.filter(a => a.platform === id);
    const online = local.filter(a => a.status === 'connected').length;
    const status = online ? `${online} 个已连接` : local.length ? '待登录' : '未连接';
    const login = !manage && local.length > 0;
    const target = login ? '#/logins' : '#/account-create';
    return `<a href="${target}${login ? '' : `?platform=${esc(id)}`}" class="platform-row">
      ${platformMark(id)}
      <span class="platform-copy">${esc(name)}${manage ? `<small>${contentTypes.map(contentTypeName).map(esc).join(' / ')}</small>` : ''}</span>
      <span class="connection ${online ? 'online' : local.length ? 'pending' : ''}">${status}</span>
      ${manage ? `<span class="add-platform">${icon('plus')}添加账号</span>` : icon('next')}
    </a>`;
  }).join('');
}

function platformBadge(platformId) {
  const id = platformId || 'douyin';
  return `<span class="platform-badge platform-${esc(id)}">${esc(platformNameOf(id))}</span>`;
}

function contentTypeName(id) {
  return ui.state?.app?.contentTypes?.[id]?.name ?? '视频';
}

function supportsContentType(platformId, contentType) {
  const meta = platformMetaFor(platformId);
  return Array.isArray(meta?.contentTypes) ? meta.contentTypes.includes(contentType) : contentType === 'video';
}

function maxImagesForContentType(contentType) {
  if (contentType === 'article') return platformMetaFor('wechat_official')?.imageMax ?? 1;
  if (contentType === 'image_text') return platformMetaFor('xiaohongshu')?.imageMax ?? 18;
  return 0;
}

function effectiveContentLimits() {
  const base = ui.state?.app?.limits ?? { title: 30, description: 1000, tags: 10, tagLength: 24 };
  const selectedIds = new Set(ui.draft.accountIds ?? []);
  const selected = (ui.state?.accounts ?? []).filter(
    (account) =>
      selectedIds.has(account.id) &&
      account.status === 'connected' &&
      supportsContentType(account.platform, ui.draft.contentType),
  );
  const metas = selected.map((account) => platformMetaFor(account.platform)).filter(Boolean);
  const fallbackMeta = Object.values(ui.state?.app?.platforms ?? {}).find((meta) =>
    (meta.contentTypes ?? ['video']).includes(ui.draft.contentType || 'video'),
  );
  const limitMetas = metas.length ? metas : fallbackMeta ? [fallbackMeta] : [];
  return {
    ...base,
    title: limitMetas.length ? Math.min(...limitMetas.map((meta) => meta.titleMax)) : base.title,
    tags: limitMetas.length ? Math.min(...limitMetas.map((meta) => meta.tagsMax)) : base.tags,
    description: limitMetas.length
      ? Math.min(...limitMetas.map((meta) => meta.descriptionMax ?? base.description))
      : base.description,
    notes: limitMetas.flatMap((meta) => meta.notes ?? []),
    platformName: limitMetas.map((meta) => meta.name).join(' + ') || '平台',
  };
}

function taskStatusMeta(status) {
  return TASK_STATUS[status] ?? { label: status || '未知', cls: '' };
}

// ───────────────────────────── application state ─────────────────────────────

function createDraft() {
  return {
    accountIds: [],
    accountsTouched: false,
    title: '',
    description: '',
    tags: '',
    mode: 'auto',
    contentType: 'video',
    file: null,
    previewUrl: null,
    imageItems: [],
    submitting: false,
    uploadProgress: null,
    scheduleMode: 'now',
    scheduledLocal: '',
  };
}

const ui = {
  route: 'dashboard',
  days: 7,
  dense: true,
  metricPlatform: 'all',
  state: null,
  stateError: null,
  polling: false,
  lastSignature: '',
  lastError: '',
  expandedTaskId: null,
  logs: new Map(),
  logsLoading: new Set(),
  filter: 'all',
  newAccount: { name: '', note: '', platform: 'douyin' },
  accountSubmitting: false,
  draft: createDraft(),
  publishError: '',
  platformFilter: 'all',
};

const viewEl = document.getElementById('view');
const dialogEl = document.getElementById('app-dialog');
const toastRoot = document.getElementById('toast-root');
let pendingDialog = null;

// ───────────────────────────── networking ───────────────────────────────────

async function api(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') headers['X-FlowDeck-Request'] = '1';
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, { method, headers, body: payload, cache: 'no-store' });
  } catch {
    throw new Error('无法连接本地服务，请确认服务仍在运行。');
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    // non-JSON error body
  }
  if (!response.ok) {
    const error = new Error(data?.error?.message || `请求失败（${response.status}）`);
    error.code = data?.error?.code;
    error.field = data?.error?.field;
    throw error;
  }
  return data;
}

function uploadTaskWithProgress(formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/tasks');
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('X-FlowDeck-Request', '1');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(1, event.loaded / event.total));
    };
    xhr.upload.onload = () => onProgress(1);
    xhr.onload = () => {
      let data = xhr.response;
      if (!data && typeof xhr.responseText === 'string') {
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          data = null;
        }
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
        reject(new Error(data?.error?.message || `上传失败（${xhr.status}）`));
      }
    };
    xhr.onerror = () => reject(new Error('网络错误，内容没有上传成功，请重试。'));
    xhr.onabort = () => reject(new Error('上传已取消。'));
    xhr.send(formData);
  });
}

let requestNumber = 0;
async function refreshState() {
  const request = ++requestNumber;
  try {
    const response = await fetch('/api/state', { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const state = await response.json();
    if (request !== requestNumber) return;
    ui.state = state;
    ui.stateError = null;
  } catch {
    if (request === requestNumber) ui.stateError = '无法连接本地服务';
  }
}

function stateSignature() {
  if (!ui.state) return 'null';
  const { accounts, tasks, stats, app, metrics } = ui.state;
  switch (ui.route) {
    case 'guide':
    case 'account-create': return JSON.stringify(app);
    case 'metrics': return JSON.stringify([app, accounts, metrics]);
    case 'accounts':
    case 'publish':
    case 'preview': return JSON.stringify([app, accounts]);
    case 'dashboard': return JSON.stringify([app, stats, accounts, tasks, new Date().toDateString()]);
    default: return JSON.stringify([app, accounts, tasks]);
  }
}

function isEditing() {
  const element = document.activeElement;
  if (!element || !element.matches) return false;
  // Selects are task/account filters. Treating a focused filter as "editing"
  // froze the whole task list (new tasks and withdrawals did not appear until
  // the user manually clicked elsewhere or refreshed). Only defer polling
  // while the user is genuinely typing into a text field.
  if (element.matches('select')) return false;
  return element.matches(
    'input:not([type="hidden"]):not([type="file"]):not([type="radio"]):not([type="checkbox"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="color"]), textarea, [contenteditable="true"]',
  );
}

function maybeRender() {
  updateNav();
  const signature = stateSignature();
  if (signature === ui.lastSignature && (ui.stateError || '') === ui.lastError) return;
  if (isEditing() || dialogEl.open) return;
  renderNow(signature);
}

async function pollLoop() {
  if (ui.polling) return;
  ui.polling = true;
  try {
    await refreshState();
  } finally {
    ui.polling = false;
  }
  maybeRender();
  window.setTimeout(pollLoop, document.hidden ? 5000 : 1500);
}

// If a state update arrived while a text field had focus, render it as soon as
// that field is left instead of waiting for the next poll (or forever if the
// task page had its platform <select> focused — handled in isEditing now).
document.addEventListener('focusout', () => {
  window.setTimeout(() => {
    if (ui.state) maybeRender();
  }, 0);
});

// ───────────────────────────── toasts & dialog ──────────────────────────────

function toast(message, type = 'success') {
  const element = document.createElement('div');
  element.className = `toast toast-${type}`;
  element.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const symbol = type === 'error' ? '!' : type === 'info' ? 'i' : '✓';
  element.innerHTML = `<span class="toast-icon" aria-hidden="true">${symbol}</span><span>${esc(message)}</span>`;
  toastRoot.appendChild(element);
  requestAnimationFrame(() => element.classList.add('show'));
  window.setTimeout(() => {
    element.classList.remove('show');
    window.setTimeout(() => element.remove(), 260);
  }, 4600);
}

function openConfirmDialog({ title, text, note = '', confirmLabel = '确认', cancelLabel = '取消', tone = 'primary', iconName = 'alert' }) {
  return new Promise((resolve) => {
    dialogEl.returnValue = 'cancel';
    const danger = tone === 'danger';
    dialogEl.innerHTML = `
      <div class="dialog-inner">
        <div class="dialog-icon ${danger ? 'danger' : ''}">${icon(iconName)}</div>
        <h2 id="dialog-title" class="dialog-title">${esc(title)}</h2>
        <p class="dialog-text">${esc(text)}</p>
        ${note ? `<div class="dialog-note">${esc(note)}</div>` : ''}
        <div class="dialog-actions">
          <button type="button" class="btn btn-ghost" data-dialog-action="cancel">${esc(cancelLabel)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-dialog-action="confirm">${esc(confirmLabel)}</button>
        </div>
      </div>`;
    pendingDialog = resolve;
    dialogEl.showModal();
    const focusTarget = dialogEl.querySelector(danger ? '[data-dialog-action="cancel"]' : '[data-dialog-action="confirm"]');
    focusTarget?.focus();
  });
}

dialogEl.addEventListener('click', (event) => {
  const button = event.target.closest('[data-dialog-action]');
  if (button) {
    dialogEl.close(button.dataset.dialogAction);
    return;
  }
  if (event.target === dialogEl) dialogEl.close('cancel');
});

dialogEl.addEventListener('close', () => {
  const resolve = pendingDialog;
  pendingDialog = null;
  resolve?.(dialogEl.returnValue === 'confirm');
});

// ───────────────────────────── shared render pieces ─────────────────────────

function pageHead(actionsHtml = '') {
  const meta = ROUTES[ui.route];
  const home = ui.route === 'dashboard';
  const today = home && new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
  }).format(new Date()).replace('星期', ' 星期');
  return `<header class="page-head">
    <div>
      <h1 class="page-title" tabindex="-1">${meta.title}</h1>
      ${home ? `<span class="today">${icon('calendar')}${today}</span>` : `<p class="page-subtitle">${meta.subtitle}</p>`}
    </div>
    <div class="page-actions">
      ${actionsHtml}
    </div>
  </header>`;
}

function statusPill(label, cls = '') {
  return `<span class="status-pill ${cls}">${esc(label)}</span>`;
}

function emptyState({ iconName = 'film', title, text = '', actionHtml = '', compact = false }) {
  return `
    <div class="empty ${compact ? 'empty-compact' : ''}">
      <div class="empty-icon">${icon(iconName)}</div>
      <h2 class="empty-title">${esc(title)}</h2>
      ${text ? `<p class="empty-text">${esc(text)}</p>` : ''}
      ${actionHtml}
    </div>`;
}

function renderTagChips(raw) {
  return parseTagsClient(raw)
    .map((tag) => `<span class="tag-chip">#${esc(tag)}</span>`)
    .join('');
}

function renderPreviewTags(raw) {
  return parseTagsClient(raw)
    .map((tag) => `<span class="hashtag">#${esc(tag)}</span>`)
    .join('');
}

// ───────────────────────────── dashboard view ───────────────────────────────

function miniTask(task) {
  const status = taskStatusMeta(task.status);
  const account = ui.state.accounts.find(item => item.id === task.accountId);
  return `<a class="mini-task" href="#/tasks?status=all&amp;task=${encodeURIComponent(task.id)}">
    <span class="mini-body">${platformMark(task.platform ?? 'douyin')}<span>
      <span class="mini-title">${esc(task.title)}</span>
      <span class="mini-meta">${esc(accountLabel(account))} · ${esc(contentTypeName(task.contentType || 'video'))}</span>
    </span></span>
    ${statusPill(status.label, status.cls)}
    <time title="${esc(formatAbsolute(task.createdAt))}">${esc(formatRelative(task.createdAt))}</time>
    ${icon('next')}
  </a>`;
}

function launchpad(ready, hasAccount) {
  return `<section class="panel launchpad">
    <div class="welcome">
      <h2>${ready ? '准备好发布第一条作品了' : '从这里开始多平台发布'}</h2>
      <p>${ready ? '选择发布形式，上传一次素材即可分发给多个账号。' : '连接创作账号，统一管理视频、图文与文章。'}</p>
      <a href="#/guide">查看使用指导 ${icon('arrow')}</a>
    </div>
    <div class="runway">
      ${[
        [hasAccount?'logins':'account-create','users',ready?'管理已连接账号':hasAccount?'扫码登录':'添加第一个账号','连接创作平台'],
        ['publish','film','准备素材和文案','选择发布形式并预览'],
        ['tasks','clipboard','跟踪发布进度','查看任务与执行日志'],
      ].map(([href,glyph,name,tip],i)=>`<a href="#/${href}" class="start-link">
        <span>${icon(i===0 && ready ? 'check' : glyph)}</span>
        <div><b>${name}</b><small>${tip}</small></div>${icon('next')}
      </a>`).join('')}
    </div>
  </section>`;
}

function renderDashboard() {
  const {stats, accounts, tasks, app} = ui.state;
  const ready = stats.connected > 0;
  const action = ready ? '新建发布' : accounts.length ? '扫码登录' : '添加账号';
  const target = ready ? 'publish' : accounts.length ? 'logins' : 'account-create';
  const count = n => n.toLocaleString('zh-CN');
  const cards = [
    ['发布任务', stats.total, 'blue', 'all', stats.total>=200?'最近 200 条记录':`${stats.active} 进行中 · ${stats.scheduled} 已定时`],
    ['已发布', stats.published, 'green', 'published', stats.total ? `占当前任务 ${(stats.published/stats.total*100).toFixed(1)}%` : '暂无发布记录'],
    ['待确认', stats.awaitingConfirm, 'amber', 'awaiting_confirm', stats.awaitingConfirm?'等待手动确认':'暂无待确认任务'],
    ['发布失败', stats.failed, 'red', 'failed', stats.failed?'查看失败原因':'暂无失败记录'],
  ].map(([label, value, color, status, hint]) => `<a class="stat-card tint-${color}" href="#/tasks?status=${status}">
      <span class="stat-body">${label}<strong>${count(value)}</strong><small>${hint}</small></span>
      ${tileArtwork(color)}
    </a>`).join('');
  const recent = `<section class="panel recent">
    <div class="board-head"><h2>最近任务</h2>
      <a class="panel-link" href="#/tasks?status=all">查看全部 ${icon('next')}</a>
    </div>
    <div class="recent-list">${tasks.slice(0,5).map(miniTask).join('')}</div>
  </section>`;
  return `
    ${pageHead(`<a class="btn btn-primary" href="#/${target}">${icon('plus')}${action}</a>`)}
    <section class="stats-grid" aria-label="发布概览">${cards}</section>
    <div class="dashboard-grid">
      ${tasks.length ? reportPanels(tasks, ui.days, app.platforms, esc) + recent : launchpad(ready, accounts.length > 0)}
      <section class="panel platforms">
        <div class="board-head"><h2>平台账号</h2>
          <a class="panel-link" href="#/accounts">管理账号 ${icon('next')}</a>
        </div>
        <div class="platforms-body">${platformList()}</div>
      </section>
    </div>`;
}

function renderGuidePage() {
  const steps = [
    {
      num: '01',
      title: '创建账号并扫码登录',
      text: '打开「账号管理」，点「创建账号」选择平台（抖音 / 小红书 / 快手 / 微信视频号 / 微信公众号），填写本地名称和备注。创建成功后会自动进入「账号登录信息」页，点击账号卡片上的「扫码登录」，按弹出的浏览器窗口完成扫码。每个平台账号有独立的本地登录会话。',
      href: '#/accounts',
      action: '前往账号管理',
    },
    {
      num: '02',
      title: '选择发布形式并准备素材',
      text: '打开「新建发布」，先选视频、小红书图文笔记或公众号文章。切换后账号列表和上传区会一起变化：视频支持 MP4 / MOV / M4V；图文笔记可选 1–18 张图片；公众号文章填写标题和纯文本正文，并选 1 张封面图。',
      href: '#/publish',
      action: '前往新建发布',
    },
    {
      num: '03',
      title: '填写内容，检查预览',
      text: '填写标题、正文/简介和话题，选择立即发布或本地定时。点右上角「预览发布效果」会进入独立的发布预览页，查看手机排版、发布形式、时间、方式和目标账号；「返回修改」不会丢失草稿，预览本身不会提交发布。',
      href: '#/publish',
      action: '去填写并预览',
    },
    {
      num: '04',
      title: '查看任务记录与撤销',
      text: '任务在「任务记录」页自动刷新，可展开日志查看进度和错误。失败可重试；已发布作品可点「撤销作品」，平台确认删除成功后本地任务卡会自动消失。',
      href: '#/tasks',
      action: '查看任务记录',
    },
    {
      num: '05',
      title: '同步并查看作品数据',
      text: '在「作品数据」点「同步全部平台」或「同步此平台」，只读读取平台创作者后台的全部已发布作品。每个平台卡片内逐条显示播放、点赞、评论、收藏、分享，并提供打开真实作品页面的按钮。',
      href: '#/metrics',
      action: '查看作品数据',
    },
  ];
  const shortcuts = [
    ['#/accounts', '创建 / 登录账号'],
    ['#/publish', '新建发布'],
    ['#/tasks', '任务记录'],
    ['#/metrics', '作品数据'],
  ]
    .map(([href, label]) => `<a class="btn btn-soft btn-sm" href="${href}">${label}</a>`)
    .join('');
  const cards = steps
    .map(
      (step) => `
        <article class="guide-step">
          <div class="guide-step-head"><span class="guide-step-num">${step.num}</span><h2>${esc(step.title)}</h2></div>
          <p>${esc(step.text)}</p>
          <a class="btn btn-ghost btn-sm" href="${step.href}">${esc(step.action)} →</a>
        </article>`,
    )
    .join('');
  return `
    ${pageHead()}
    <section class="panel guide-intro">
      <div>
        <p class="eyebrow">START HERE</p>
        <h2>发布流程</h2>
        <p class="panel-sub">连接账号，准备素材，核对发布设置，再查看任务和作品表现。</p>
      </div>
      <div class="guide-shortcuts">${shortcuts}</div>
    </section>
    <div class="guide-grid">${cards}</div>`;
}

function metricDisplay(value) {
  if (value === null || value === undefined || value === '') return '—';
  const number = Number(value);
  return Number.isFinite(number) ? new Intl.NumberFormat('zh-CN').format(number) : '—';
}

function metricsPostCard(post, account) {
  const actionLabels = {
    douyin: '打开抖音作品页',
    xiaohongshu: '打开小红书笔记',
    kuaishou: '打开快手作品',
    wechat_channels: '打开视频号作品',
    wechat_official: '打开公众号文章',
  };
  const actionLabel = actionLabels[post.platform] ?? '打开作品页';
  const typeLabel = post.contentType ? contentTypeName(post.contentType) : '';
  const managementLinks = {
    douyin: 'https://creator.douyin.com/creator-micro/content/manage?enter_from=publish',
    xiaohongshu: 'https://creator.xiaohongshu.com/new/note-manager',
    kuaishou: 'https://cp.kuaishou.com/article/manage/video',
    wechat_channels: 'https://channels.weixin.qq.com/platform/post/list',
    wechat_official: 'https://mp.weixin.qq.com/',
  };
  const href = post.url || managementLinks[post.platform];
  const isDirect = Boolean(post.url);
  const openButton = href
    ? `<a class="btn btn-soft btn-sm metrics-post-open" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${isDirect ? '在新窗口打开该作品的平台页面' : '平台没有返回该作品的直达链接，将打开作品管理页'}">${icon('external')}${esc(isDirect ? actionLabel : '打开作品管理页')}</a>`
    : '<span class="metrics-post-no-link">暂未获取作品链接</span>';
  return `
    <article class="metrics-post">
      <div class="metrics-post-head">
        <div class="metrics-post-heading">
          <strong class="metrics-post-title">${esc(post.title || '（无标题）')}</strong>
          ${typeLabel ? `<span class="mode-tag content-type-tag">${esc(typeLabel)}</span>` : ''}
        </div>
        ${openButton}
      </div>
      <div class="metrics-post-meta">
        <span>${esc(account ? accountLabel(account) : '未知账号')}</span><span>·</span>
        <span>${post.publishedAt ? esc(formatDateTime(post.publishedAt)) : '发布时间未知'}</span>
      </div>
      <div class="metrics-post-stats">
        <span><small>播放</small><b>${metricDisplay(post.plays)}</b></span>
        <span><small>点赞</small><b class="metrics-like-number">${metricDisplay(post.likes)}</b></span>
        <span><small>评论</small><b>${metricDisplay(post.comments)}</b></span>
        <span><small>收藏</small><b>${metricDisplay(post.favorites)}</b></span>
        <span><small>分享</small><b>${metricDisplay(post.shares)}</b></span>
      </div>
    </article>`;
}

function sumMetric(posts, field) {
  if (posts.length === 0) return 0;
  let total = 0;
  let known = 0;
  for (const post of posts) {
    if (post[field] == null || post[field] === '') continue;
    const value = Number(post[field]);
    if (Number.isFinite(value)) {
      total += value;
      known += 1;
    }
  }
  return known ? total : null;
}

function metricsSummary(posts) {
  const metrics = [['plays','播放量','film'],['likes','点赞','sparkle'],['comments','评论','clipboard'],['favorites','收藏','grid'],['shares','分享','send']];
  return `<section class="metric-strip panel">
    ${metrics.map(([key, label, glyph])=>`<div>
      <span>${icon(glyph)}${label}</span><strong>${posts.length?metricDisplay(sumMetric(posts,key)):'—'}</strong>
    </div>`).join('')}
  </section>`;
}

function renderMetrics() {
  const { accounts = [] } = ui.state;
  const metrics = ui.state.metrics ?? {};
  const posts = Array.isArray(metrics.posts) ? metrics.posts : [];
  const syncStates = Array.isArray(metrics.syncStates) ? metrics.syncStates : [];
  const run = metrics.run;
  const stateByAccount = new Map(syncStates.map((state) => [state.accountId, state]));
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const platformIds = Object.keys(ui.state.app.platforms ?? {});
  const connectedAccounts = accounts.filter((account) => account.status === 'connected');
  const currentAccount = run?.currentAccountId ? accountsById.get(run.currentAccountId) : null;

  const syncAllButton = `<button class="btn btn-primary btn-sm" type="button" data-action="sync-metrics" ${
    run?.running || connectedAccounts.length === 0 ? 'disabled' : ''
  }>${icon('refresh')}${run?.running ? '正在同步…' : '同步全部平台'}</button>`;

  const progressHtml = run?.running
    ? `<div class="metrics-progress"><span class="spinner" aria-hidden="true"></span><span>正在同步作品数据 ${run.completed}/${run.total}${
        currentAccount ? ` · ${esc(accountLabel(currentAccount))}` : ''
      }${currentAccount?.activity?.message ? ` · ${esc(currentAccount.activity.message)}` : ''}</span></div>`
    : '';

  const scoped = ui.metricPlatform === 'all' ? posts : posts.filter(post => post.platform === ui.metricPlatform);
  const choices = ['all', ...platformIds].map(id =>
    `<option value="${esc(id)}" ${ui.metricPlatform===id?'selected':''}>${id==='all'?'全部平台':esc(platformNameOf(id))}</option>`).join('');
  const platformCards = platformIds
    .filter(platform=>ui.metricPlatform==='all' || platform===ui.metricPlatform)
    .map((platform) => {
      const platformAccounts = accounts.filter((account) => account.platform === platform);
      const connected = platformAccounts.filter((account) => account.status === 'connected');
      const platformPosts = posts
        .filter((post) => post.platform === platform)
        .sort((left, right) => new Date(right.publishedAt || 0) - new Date(left.publishedAt || 0));
      const states = platformAccounts.map((account) => stateByAccount.get(account.id)).filter(Boolean);
      const synced = states.filter((state) => state.syncedAt);
      const hasSynced = synced.length > 0;
      const syncing = platformAccounts.some((account) => account.activity?.type === 'metrics');
      const latestSync = synced.map((state) => state.syncedAt).sort().at(-1) ?? null;
      const likes = hasSynced ? sumMetric(platformPosts, 'likes') : null;
      const comments = hasSynced ? sumMetric(platformPosts, 'comments') : null;
      const favorites = hasSynced ? sumMetric(platformPosts, 'favorites') : null;
      const shares = hasSynced ? sumMetric(platformPosts, 'shares') : null;
      const plays = hasSynced ? sumMetric(platformPosts, 'plays') : null;
      const accountRows = platformAccounts
        .map((account) => {
          const state = stateByAccount.get(account.id);
          if (account.activity?.type === 'metrics') {
            return `<li><span>${esc(accountLabel(account))}</span><span class="metrics-account-state">同步中…</span></li>`;
          }
          if (state?.error) {
            return `<li><span>${esc(accountLabel(account))}</span><span class="metrics-account-error" title="${esc(state.error)}">${esc(state.error)}</span></li>`;
          }
          if (state?.syncedAt) {
            return `<li><span>${esc(accountLabel(account))}</span><span class="metrics-account-state">${esc(formatRelative(state.syncedAt))} · ${state.postCount} 个作品</span></li>`;
          }
          return `<li><span>${esc(accountLabel(account))}</span><span class="metrics-account-state">${account.status === 'connected' ? '尚未同步' : '未登录'}</span></li>`;
        })
        .join('');
      const syncCoverage = hasSynced
        ? `已同步 ${synced.length}/${connected.length || platformAccounts.length} 个已连接账号`
        : connected.length
          ? '尚未同步'
          : '未连接账号';
      const platformPostsHtml = platformPosts.length
        ? platformPosts.map((post) => metricsPostCard(post, accountsById.get(post.accountId))).join('')
        : `<p class="metrics-platform-empty">${hasSynced ? '已同步，当前没有已发布作品。' : '同步后在这里显示该平台的全部作品。'}</p>`;
      return `
        <article class="metrics-platform-card">
          <div class="metrics-platform-head">
            <div class="metrics-platform-name">${platformMark(platform)}<strong>${esc(platformNameOf(platform))}</strong></div>
            <span class="metrics-sync-time">${latestSync ? `更新于 ${esc(formatRelative(latestSync))}` : '暂无数据'}</span>
          </div>
          <div class="metrics-platform-likes">
            <strong>${metricDisplay(likes)}</strong><span>点赞总数</span>
          </div>
          <div class="metrics-platform-stats">
            <span><b>${hasSynced ? metricDisplay(platformPosts.length) : '—'}</b>作品</span>
            <span><b>${metricDisplay(plays)}</b>播放</span>
            <span><b>${metricDisplay(comments)}</b>评论</span>
            <span><b>${metricDisplay(favorites)}</b>收藏</span>
            <span><b>${metricDisplay(shares)}</b>分享</span>
          </div>
          <div class="metrics-platform-posts" aria-label="${esc(platformNameOf(platform))}全部作品">
            <div class="metrics-platform-posts-title">全部作品 <span>${platformPosts.length} 条</span></div>
            ${platformPostsHtml}
          </div>
          <ul class="metrics-account-list">${accountRows || '<li><span>未添加账号</span></li>'}</ul>
          <div class="metrics-platform-foot">
            <span>${esc(syncCoverage)}</span>
            <button class="btn btn-ghost btn-sm" type="button" data-action="sync-metrics" data-platform="${esc(platform)}" ${
              run?.running || syncing || connected.length === 0 ? 'disabled' : ''
            }>${syncing ? '同步中…' : '同步此平台'}</button>
          </div>
        </article>`;
    })
    .join('');

  return `
    ${pageHead(`<select id="metrics-filter" aria-label="选择作品平台" class="select">${choices}</select>${syncAllButton}`)}
    ${metricsSummary(scoped)}
    ${progressHtml}
    ${!connectedAccounts.length ? `<div class="panel metrics-help">
      <p>连接账号后，即可同步已发布的作品和互动数据。</p>
      <a class="btn btn-soft btn-sm" href="#/${accounts.length ? 'logins' : 'account-create'}">${accounts.length ? '去登录' : '添加账号'}${icon('arrow')}</a>
    </div>` : ''}
    <section class="metrics-platform-grid" aria-label="各平台作品数据与全部作品">${platformCards}</section>`;
}

// ───────────────────────────── accounts view ────────────────────────────────

function accountCard(account) {
  const status = ACCOUNT_STATUS[account.status] ?? ACCOUNT_STATUS.unknown;
  const activity = account.activity;
  const busy = Boolean(activity);
  const taskCount = ui.state.tasks.filter((task) => task.accountId === account.id).length;
  const activityMeta = activity ? ACTIVITY[activity.type] : null;
  const pill = activityMeta ? statusPill(activityMeta.label, activityMeta.cls) : statusPill(status.label, status.cls);
  const initial = esc(Array.from(account.name.trim())[0] ?? '号');
  const loginLabel = account.status === 'connected' ? '重新登录' : account.status === 'new' ? '扫码登录' : '重新登录';
  const hasCheck = account.status !== 'new';
  const canStop = activity && activity.type !== 'publish';
  const deleteTitle = taskCount
    ? `已有 ${taskCount} 条发布记录，为保留历史暂不能移除`
    : '移除账号并清除本地登录资料';
  const activityHtml = activity
    ? `<div class="activity-box"><span class="spinner" aria-hidden="true"></span><span class="activity-text">${esc(activity.message || '正在执行…')}</span>${activity.type === 'publish' ? '<a href="#/tasks">查看任务</a>' : ''}</div>`
    : '';
  const errorHtml = !activity && account.lastError ? `<p class="account-error">${esc(account.lastError)}</p>` : '';
  const taskMeta = taskCount ? ` · ${taskCount} 条发布记录` : '';

  return `
    <article data-account-id="${esc(account.id)}" class="account-card status-${esc(account.status)}">
      <div class="account-head">
        <div class="account-avatar" aria-hidden="true">${initial}</div>
        <div class="account-info">
          <h3 class="account-name">${esc(account.name)}</h3>
          <p class="account-note">${esc(account.note || '未填写备注')}</p>
        </div>
        ${pill}
      </div>
      <div class="account-meta">
        ${platformBadge(account.platform ?? 'douyin')}
        <span>上次检查：${account.lastCheckedAt ? esc(formatRelative(account.lastCheckedAt)) : '尚未检查'}</span>
        <span>${taskMeta}</span>
      </div>
      ${activityHtml}
      ${errorHtml}
      <div class="account-actions">
        <button class="btn btn-soft btn-sm" type="button" data-action="login-account" data-id="${account.id}" ${busy ? 'disabled' : ''}>${loginLabel}</button>
        ${hasCheck ? `<button class="btn btn-ghost btn-sm" type="button" data-action="check-account" data-id="${account.id}" ${busy ? 'disabled' : ''}>检查登录</button>` : ''}
        ${canStop ? `<button class="btn btn-ghost btn-sm" type="button" data-action="stop-account" data-id="${account.id}">停止</button>` : ''}
        <button class="btn btn-danger-ghost btn-sm push-right" type="button" data-action="delete-account" data-id="${account.id}" ${busy || taskCount > 0 ? 'disabled' : ''} title="${esc(deleteTitle)}">移除</button>
      </div>
    </article>`;
}

function renderAccounts() {
  const { stats } = ui.state;
  return `${pageHead(`<a class="btn btn-primary" href="#/account-create">${icon('plus')}创建账号</a>`)}
    <section class="panel account-summary">
      <span class="stat-icon blue">${icon('users')}</span>
      <div><h2 class="panel-title">我的账号</h2>
        <p class="panel-sub">共 ${stats.accounts} 个账号，${stats.connected} 个已连接，${stats.accounts - stats.connected} 个待登录</p>
      </div>
      <a class="btn btn-soft" href="#/logins">查看账号登录信息 ${icon('arrow')}</a>
    </section>
    <section class="panel platform-directory">
      <div class="panel-head"><h2 class="panel-title">选择平台添加账号</h2></div>
      ${platformList(true)}
    </section>`;
}

function renderAddAccountForm() {
  const platformOptions = Object.values(ui.state.app.platforms ?? {})
    .map(
      (meta) =>
        `<option value="${esc(meta.id)}" ${ui.newAccount.platform === meta.id ? 'selected' : ''}>${esc(meta.name)}</option>`,
    )
    .join('');
  return `
    <section class="panel accounts-add">
      <div class="panel-head">
        <div>
          <h2 class="panel-title">账号信息</h2>
          <p class="panel-sub">账号名称仅用于本地识别，每个账号的登录信息独立保存。</p>
        </div>
      </div>
      <form id="add-account-form" class="add-account-form" novalidate>
        <div class="field">
          <label class="field-label" for="new-account-platform">平台</label>
          <select class="select" id="new-account-platform" name="platform">${platformOptions}</select>
        </div>
        <div class="field">
          <label class="field-label" for="new-account-name">账号名称 <small>最多 30 字</small></label>
          <input class="input" id="new-account-name" name="name" type="text" maxlength="30" autocomplete="off" placeholder="例如：主号" value="${esc(ui.newAccount.name)}" required />
        </div>
        <div class="field">
          <label class="field-label" for="new-account-note">备注 <small>可选</small></label>
          <input class="input" id="new-account-note" name="note" type="text" maxlength="120" autocomplete="off" placeholder="例如：日常分享，仅本人使用" value="${esc(ui.newAccount.note)}" />
        </div>
        <button class="btn btn-primary" id="add-account-submit" type="submit" ${ui.accountSubmitting ? 'disabled' : ''}>
          ${ui.accountSubmitting ? '<span class="spinner" aria-hidden="true"></span>添加中…' : `${icon('plus')}添加账号`}
        </button>
      </form>
    </section>`;
}

function renderAccountLogins() {
  const accounts = ui.state.accounts;
  const body = accounts.length
    ? `<div class="account-grid">${accounts.map(accountCard).join('')}</div>`
    : `<section class="panel">${emptyState({
        iconName: 'users',
        title: '还没有连接发布账号',
        text: '添加一个本地账号，使用对应平台的 App 或微信扫码登录。',
        actionHtml: `<a class="btn btn-primary" href="#/account-create">${icon('plus')}创建账号</a>`,
      })}</section>`;
  return `${pageHead(`<a class="btn btn-ghost btn-sm" href="#/accounts">← 返回账号管理</a>`)}${body}`;
}

function renderAccountCreate() {
  return `${pageHead(`<a class="btn btn-ghost btn-sm" href="#/accounts">← 返回账号管理</a>`)}<div class="accounts-add">${renderAddAccountForm()}</div>`;
}

// ───────────────────────────── publish view ─────────────────────────────────

function connectedAccounts(contentType = ui.draft.contentType) {
  return ui.state.accounts.filter(
    (account) => account.status === 'connected' && supportsContentType(account.platform, contentType),
  );
}

function ensureDraftAccounts() {
  const connected = connectedAccounts();
  const validIds = new Set(connected.map((account) => account.id));
  ui.draft.accountIds = (ui.draft.accountIds ?? []).filter((id) => validIds.has(id));
  if (ui.draft.accountIds.length === 0 && !ui.draft.accountsTouched) {
    const idle = connected.find((account) => !account.activity);
    const initial = idle ?? connected[0];
    if (initial) ui.draft.accountIds = [initial.id];
  }
  return connected;
}

function renderPhonePreview(account, platformNames = null) {
  const draft = ui.draft;
  const title = draft.title.trim();
  const description = draft.description.trim();
  const tags = renderPreviewTags(draft.tags);
  const previewPlatformLabel = platformNames?.length
    ? platformNames.join(' + ')
    : platformNameOf(account?.platform);
  const previewType = draft.contentType || 'video';
  const imageItems = Array.isArray(draft.imageItems) ? draft.imageItems : [];
  const media = draft.previewUrl
    ? `<video class="phone-video" src="${esc(draft.previewUrl)}" muted loop playsinline autoplay preload="metadata"></video>`
    : imageItems[0]?.url
      ? `<img class="phone-video" src="${esc(imageItems[0].url)}" alt="" />`
      : `<div class="phone-placeholder">${icon('play')}<span>${
          previewType === 'video' ? '上传视频后在这里预览' : previewType === 'article' ? '选择封面后在这里预览' : '选择图片后在这里预览'
        }</span></div>`;
  return `
    <div class="preview-card">
      <div class="preview-label">实时效果预览 · ${esc(previewPlatformLabel)}</div>
      <div class="phone" aria-label="发布效果预览">
        <div class="phone-screen">
          ${media}
          <div class="phone-shade"></div>
          <div class="phone-caption">
            <div class="phone-author">@${esc(accountLabel(account))}</div>
            <div class="phone-title ${title ? '' : 'is-placeholder'}" id="pv-title">${esc(title || (previewType === 'article' ? '文章标题会显示在这里' : previewType === 'image_text' ? '笔记标题会显示在这里' : '作品标题会显示在这里'))}</div>
            <div class="phone-desc ${description ? '' : 'is-placeholder'}" id="pv-desc">${esc(description || (previewType === 'article' ? '文章正文会显示在这里…' : previewType === 'image_text' ? '笔记正文会显示在这里…' : '作品简介会显示在这里…'))}</div>
            <div class="phone-tags" id="pv-tags">${tags}</div>
          </div>
        </div>
      </div>
      <p class="preview-note">仅用于排版预览，实际展示效果以所选平台为准。</p>
      <div class="preflight">
        <div class="preflight-item">${icon('alert')}<span>遇到验证码或风险验证时，需要你在浏览器里手动完成</span></div>
      </div>
    </div>`;
}

function renderPublish() {
  const app = ui.state.app;
  const anyConnected = ui.state.accounts.some((account) => account.status === 'connected');

  if (!anyConnected) {
    const loggingIn = ui.state.accounts.find((account) => account.activity?.type === 'login');
    return `
      ${pageHead()}
      <section class="panel">
        ${emptyState({
          iconName: 'users',
          title: loggingIn ? '等待账号完成扫码登录' : '先连接一个发布账号',
          text: loggingIn
            ? '登录窗口已经打开，请切换到 Edge 完成扫码。登录成功后，这里会自动出现发布表单。'
            : '发布前需要先在「账号管理」里添加账号并扫码登录。每个账号使用独立的本地浏览器资料。',
          actionHtml: `<a class="btn btn-primary" href="${ui.state.accounts.length ? '#/logins' : '#/account-create'}">${ui.state.accounts.length ? '查看登录状态' : '去添加账号'} →</a>`,
        })}
      </section>`;
  }

  ensureDraftAccounts();
  const draft = ui.draft;
  const contentType = draft.contentType || 'video';
  const isVideo = contentType === 'video';
  const isImageText = contentType === 'image_text';
  const isArticle = contentType === 'article';
  const connected = connectedAccounts(contentType);
  if (draft.scheduleMode === 'later' && !draft.scheduledLocal) {
    draft.scheduledLocal = defaultScheduledLocalValue();
  }
  const selectedAccounts = connected.filter((account) => draft.accountIds.includes(account.id));
  const selectedPlatformIds = [...new Set(selectedAccounts.map((account) => account.platform))];
  const limits = effectiveContentLimits();
  const verificationLabel = '平台';
  const accountChoices = connected
    .map((account) => {
      const checked = draft.accountIds.includes(account.id);
      const busy = account.activity ? `（${ACTIVITY[account.activity.type]?.label ?? '忙碌中'}）` : '';
      return `
        <label class="account-choice ${checked ? 'is-selected' : ''} ${account.activity ? 'is-busy' : ''}">
          <input type="checkbox" name="publishAccounts" value="${account.id}" ${checked ? 'checked' : ''} ${draft.submitting ? 'disabled' : ''} />
          <span class="account-choice-body">
            <span class="account-choice-head">${platformBadge(account.platform)}<strong>${esc(account.name)}${esc(busy)}</strong></span>
            <span class="account-choice-sub">${esc(account.note || '独立本地会话')}</span>
          </span>
        </label>`;
    })
    .join('');
  const eligiblePlatforms = Object.values(app.platforms ?? {}).filter((meta) =>
    (meta.contentTypes ?? ['video']).includes(contentType),
  );
  const unavailablePlatforms = eligiblePlatforms.filter(
    (meta) => !connected.some((account) => account.platform === meta.id),
  );
  const missingPlatforms = unavailablePlatforms.map((meta) => meta.name);
  const unavailableChoices = unavailablePlatforms
    .map((meta) => {
      const existing = ui.state.accounts.find((account) => account.platform === meta.id);
      const statusLabel =
        existing?.status === 'expired' ? '登录已失效' : existing ? '尚未登录' : '未连接';
      return `
        <div class="account-choice is-unavailable">
          <input type="checkbox" disabled aria-label="${esc(platformNameOf(meta.id))}当前不可选" />
          <span class="account-choice-body">
            <span class="account-choice-head">${platformBadge(meta.id)}<strong>${existing ? `${esc(existing.name)} · ` : ''}${statusLabel}</strong></span>
            <span class="account-choice-sub">去「账号管理」扫码登录后即可勾选</span>
          </span>
        </div>`;
    })
    .join('');
  const contentTypeOptions = Object.values(app.contentTypes ?? {})
    .map(
      (meta) => `
        <label class="content-type-option">
          <input type="radio" name="contentType" value="${esc(meta.id)}" ${meta.id === contentType ? 'checked' : ''} ${draft.submitting ? 'disabled' : ''} />
          ${icon(meta.id === 'article' ? 'clipboard' : meta.id === 'image_text' ? 'image' : 'film')}
          <span class="content-type-copy"><strong>${esc(meta.name)}</strong><small>${esc(meta.description ?? '')}</small></span>
        </label>`,
    )
    .join('');
  const accept = app.allowedVideoExtensions.join(',');
  const imageAccept = (app.allowedImageExtensions ?? []).join(',');
  const titleLength = charLength(draft.title);
  const tagLine = parseTagsClient(draft.tags).map((tag) => `#${tag}`).join(' ');
  const descText = draft.description.trim();
  const usedChars = charLength(descText) + (tagLine ? charLength(tagLine) + (descText ? 1 : 0) : 0);
  const file = draft.file;
  const imageItems = Array.isArray(draft.imageItems) ? draft.imageItems : [];
  const maxImages = maxImagesForContentType(contentType);
  const ext = file ? (file.name.split('.').pop() || 'video').toUpperCase() : '';
  const dropzoneInner = isVideo
    ? file
      ? `
        <span class="file-ext">${esc(ext)}</span>
        <span class="dropzone-copy">
          <strong>${esc(file.name)}</strong>
          <span>${formatBytes(file.size)} · 点击可重新选择视频</span>
        </span>
        <button class="btn btn-ghost btn-sm" type="button" data-action="clear-file">移除</button>`
      : `
        <span class="dropzone-icon">${icon('upload')}</span>
        <span class="dropzone-copy">
          <strong>拖拽视频到这里，或点击选择</strong>
          <span>支持 ${app.allowedVideoExtensions.map((value) => value.slice(1).toUpperCase()).join(' / ')}，最大 ${app.maxUploadMb} MB</span>
        </span>`
    : imageItems.length
      ? `
        <span class="dropzone-icon">${icon('upload')}</span>
        <span class="dropzone-copy">
          <strong>${isArticle ? '已选择封面图' : `已选择 ${imageItems.length} / ${maxImages} 张图片`}</strong>
          <span>${
            isArticle
              ? `${esc(imageItems[0].file.name)} · ${formatBytes(imageItems[0].file.size)} · 点击可重新选择`
              : `点击可继续添加图片（还可添加 ${Math.max(0, maxImages - imageItems.length)} 张）`
          }</span>
        </span>
        <button class="btn btn-ghost btn-sm" type="button" data-action="clear-images">移除全部</button>`
      : `
        <span class="dropzone-icon">${icon('upload')}</span>
        <span class="dropzone-copy">
          <strong>${isArticle ? '拖拽公众号封面图到这里，或点击选择' : '拖拽图片到这里，或点击选择（可多选）'}</strong>
          <span>${
            isArticle
              ? `1 张封面图 · 支持 ${app.allowedImageExtensions.map((value) => value.slice(1).toUpperCase()).join(' / ')} · 最大 ${app.maxImageMb} MB`
              : `支持 ${app.allowedImageExtensions.map((value) => value.slice(1).toUpperCase()).join(' / ')}，每张最大 ${app.maxImageMb} MB，最多 ${maxImages} 张`
          }</span>
        </span>`;
  const imagePreviewsHtml =
    !isVideo && imageItems.length
      ? `<div class="image-previews">
          ${imageItems
            .map(
              (item, index) => `
                <div class="image-preview">
                  <img src="${esc(item.url)}" alt="${esc(item.file.name)}" />
                  <button class="image-remove" type="button" data-action="remove-image" data-index="${index}" aria-label="移除 ${esc(item.file.name)}">${icon('x')}</button>
                </div>`,
            )
            .join('')}
        </div>`
      : '';
  const uploadNoun = isVideo ? '视频' : isArticle ? '封面' : '图片';
  const progress = Number(draft.uploadProgress || 0);
  const progressPercent = Math.round(progress * 100);
  const uploadLabel =
    progress >= 1
      ? '上传完成，等待本地服务处理…'
      : progress > 0
        ? `正在上传${uploadNoun} ${progressPercent}%`
        : '正在准备上传…';
  const scheduleConfig = app.schedule ?? { minLeadMinutes: 1, maxAheadDays: 365, missedGraceMinutes: 5 };
  const isScheduledDraft = draft.scheduleMode === 'later';
  const scheduleMin = minScheduledLocalValue();
  const submitLabel = draft.submitting
    ? `<span class="spinner" aria-hidden="true"></span>${progress >= 1 ? '正在加入队列…' : `正在上传${uploadNoun}…`}`
    : isScheduledDraft
      ? draft.mode === 'auto'
        ? `${icon('send')}安排定时自动发布`
        : `${icon('send')}安排定时任务`
      : draft.mode === 'auto'
        ? `${icon('send')}自动发布`
        : `${icon('send')}加入发布队列`;
  const publishFootnote = isScheduledDraft
    ? draft.mode === 'auto'
      ? `本地定时 + 全自动：到点后自动上传并直接发布，不会停下等你确认（若${verificationLabel}要求安全验证，仍需你在浏览器窗口中手动完成）。需要矩阵工坊服务和电脑保持运行；到点后超过 ${scheduleConfig.missedGraceMinutes} 分钟仍无法执行会失败，不会延迟误发。`
      : `本地定时 + 确认后发布：到点后自动上传并填好内容，随后停在“待确认”等你在任务页确认。需要矩阵工坊服务和电脑保持运行；到点后超过 ${scheduleConfig.missedGraceMinutes} 分钟仍无法执行会失败，不会延迟误发。`
    : draft.mode === 'confirm'
      ? '点击后只会创建任务并把内容准备好，不会立刻发布。请在任务页点击「确认发布」完成最后一步。'
      : `全自动模式：加入队列后，内容就绪即自动点击「发布」，不会停下等你确认。若${verificationLabel}要求安全验证，仍需你在浏览器窗口中手动完成，否则任务可能失败。`;
  const busyAccount = selectedAccounts.find((account) => account.activity);
  const guidanceBadges = selectedAccounts.map((account) => platformBadge(account.platform)).join('');
  const guidanceText =
    connected.length === 0
      ? `当前“${contentTypeName(contentType)}”还没有已登录的可用账号；请先到「账号管理」添加并登录对应平台。`
      : selectedAccounts.length === 0
        ? '请至少勾选一个已连接的发布账号。'
      : selectedAccounts.length === 1
        ? (platformMetaFor(selectedAccounts[0].platform)?.notes ?? []).join(' · ') || '当前平台的发布参数'
        : `已选 ${selectedAccounts.length} 个账号、${selectedPlatformIds.length} 个平台；将分别生成 ${selectedAccounts.length} 条任务，标题、话题上限按最严格的已选平台计算。`;
  const missingPlatformHint = missingPlatforms.length
    ? `<p class="hint">${esc(missingPlatforms.join('、'))} 暂不可用。<a href="#/accounts">前往账号管理</a></p>`
    : '';
  const sectionTitle = isArticle ? '填写公众号文章' : isImageText ? '填写小红书图文' : '填写作品信息';
  const titleLabel = isArticle ? '文章标题' : isImageText ? '笔记标题' : '作品标题';
  const descLabel = isArticle ? '文章正文' : isImageText ? '笔记正文' : '作品简介';
  const descPlaceholder = isArticle
    ? '输入公众号文章正文，段落之间空一行…'
    : isImageText
      ? '写一点这篇笔记的故事或看点…'
      : '写一点这条视频的故事或看点…';
  const descHint = isArticle
    ? `正文为纯文本，最多 ${limits.description} 字，段落之间空一行；文章会写入公众号编辑器。`
    : `简介和话题合计最多 ${limits.description} 字；计数器会把下面的话题也算进去。`;

  return `
    ${pageHead(`<a class="btn btn-soft btn-sm" href="#/preview">${icon('film')}预览发布效果</a>`)}
    <div class="publish-grid">
      <form id="publish-form" class="panel publish-form" novalidate>
        <section class="form-section">
          <div class="section-heading">
            <span class="step-badge">1</span>
            <div><h2>选择发布形式与素材</h2><p>各形式单独暂存，刷新或关闭后清空。</p></div>
          </div>
          <div class="form-stack">
            <div class="field">
              <span class="sr-only">发布形式</span>
              <div class="content-type-options" role="radiogroup" aria-label="发布形式">${contentTypeOptions}</div>
            </div>
            <div class="field">
              <span class="field-label">发布账号 <small>可多选 · 仅展示支持${esc(contentTypeName(contentType))}的平台</small></span>
              <div class="account-picker" id="account-picker" role="group" aria-label="选择要发布的账号（可多选）">
                ${accountChoices}
                ${unavailableChoices}
              </div>
              <div class="platform-guidance">
                ${guidanceBadges}
                <span>${esc(guidanceText)}</span>
              </div>
              ${missingPlatformHint}
              ${
                busyAccount
                  ? `<p class="hint hint-warning">${
                      draft.scheduleMode === 'now'
                        ? `账号「${esc(busyAccount.name)}」正在执行其他操作，请等待空闲后再提交，或把「发布时间」改为定时开始。`
                        : `账号「${esc(busyAccount.name)}」当前正在执行其他操作；到点后若仍忙碌会等待空闲，超过可执行窗口则失败。`
                    }</p>`
                  : ''
              }
            </div>
            <div class="field">
              <span class="field-label">${
                isVideo
                  ? `视频文件 <small>单个文件，最大 ${app.maxUploadMb} MB</small>`
                  : isArticle
                    ? `公众号封面 <small>1 张封面图 · 最大 ${app.maxImageMb} MB</small>`
                    : `笔记图片 <small>${imageItems.length}/${maxImages} 张 · 每张最大 ${app.maxImageMb} MB</small>`
              }</span>
              <div class="dropzone ${(isVideo ? file : imageItems.length) ? 'has-file' : ''}" id="dropzone" role="button" tabindex="0" aria-label="${
                isVideo ? '选择或拖拽视频文件' : isArticle ? '选择或拖拽公众号封面图' : '选择或拖拽笔记图片'
              }">
                ${dropzoneInner}
              </div>
              <input class="sr-only" id="${isVideo ? 'video-input' : 'image-input'}" type="file" accept="${esc(isVideo ? accept : imageAccept)}" ${isVideo || isArticle ? '' : 'multiple'} tabindex="-1" aria-hidden="true" />
              ${imagePreviewsHtml}
              <p class="hint">${
                isVideo
                  ? '上传同一个视频到多个账号时，只需选择一次文件。'
                  : isArticle
                    ? '封面图会保存到本机，再上传到微信公众号图片库；文章正文按纯文本写入。'
                    : '图片会保存到本机，再交给小红书图文发布页上传。'
              }</p>
            </div>
          </div>
        </section>

        <section class="form-section">
          <div class="section-heading">
            <span class="step-badge">2</span>
            <div><h2>${esc(sectionTitle)}</h2><p>自动写入所选平台的标题、正文${isArticle ? '' : '和话题'}。确认模式下发布前仍可在浏览器中修改。</p></div>
          </div>
          <div class="form-stack">
            <div class="field">
              <label class="field-label" for="title-input">${esc(titleLabel)} <span class="counter ${titleLength > limits.title ? 'over' : ''}" id="title-counter">${titleLength}/${limits.title}</span></label>
              <input class="input" id="title-input" name="title" type="text" maxlength="${limits.title}" autocomplete="off" placeholder="例如：周末去海边，记录了一整天的风" value="${esc(draft.title)}" />
            </div>
            <div class="field">
              <label class="field-label" for="desc-input">${esc(descLabel)} <span class="counter ${usedChars > limits.description ? 'over' : ''}" id="desc-counter">${usedChars}/${limits.description}</span></label>
              <textarea class="textarea ${isArticle ? 'textarea-article' : ''}" id="desc-input" name="description" maxlength="${limits.description}" placeholder="${esc(descPlaceholder)}">${esc(draft.description)}</textarea>
              <p class="hint">${esc(descHint)}</p>
            </div>
            ${
              isArticle
                ? ''
                : `<div class="field">
                    <label class="field-label" for="tags-input">话题 <small>用逗号或空格分隔，最多 ${limits.tags} 个</small></label>
                    <input class="input" id="tags-input" name="tags" type="text" autocomplete="off" placeholder="旅行, 日常, vlog（# 可加可不加）" value="${esc(draft.tags)}" />
                    <div class="tag-preview" id="tag-preview">${renderTagChips(draft.tags)}</div>
                  </div>`
            }
          </div>
        </section>

        <section class="form-section">
          <div class="section-heading">
            <span class="step-badge">3</span>
            <div><h2>选择发布方式</h2><p>新任务默认全自动：提交后自动发布，不再弹出人工确认；只有你主动选择「确认后发布」时才会停下等你确认。</p></div>
          </div>
          <div class="mode-options">
            <label class="mode-option">
              <input type="radio" name="mode" value="auto" ${draft.mode === 'auto' ? 'checked' : ''} />
              <span class="mode-radio" aria-hidden="true"></span>
              <span class="mode-text"><strong>自动发布（默认）</strong><small>上传、填写完成后自动点击「发布」，无需人工点确认；平台要求安全验证时仍需你在浏览器完成。</small></span>
            </label>
            <label class="mode-option">
              <input type="radio" name="mode" value="confirm" ${draft.mode === 'confirm' ? 'checked' : ''} />
              <span class="mode-radio" aria-hidden="true"></span>
              <span class="mode-text"><strong>确认后发布（可选）</strong><small>内容准备好后停在「待确认」，由你手动点确认才提交。</small></span>
            </label>
          </div>
        </section>

        <section class="form-section">
          <div class="section-heading">
            <span class="step-badge">4</span>
            <div><h2>发布时间</h2><p>默认立即开始；也可以让矩阵工坊在未来的某个本地时间自动执行。</p></div>
          </div>
          <div class="form-stack">
            <div class="mode-options">
              <label class="mode-option">
                <input type="radio" name="scheduleMode" value="now" ${!isScheduledDraft ? 'checked' : ''} />
                <span class="mode-radio" aria-hidden="true"></span>
                <span class="mode-text"><strong>立即开始</strong><small>创建任务后立刻进入发布流程。</small></span>
              </label>
              <label class="mode-option">
                <input type="radio" name="scheduleMode" value="later" ${isScheduledDraft ? 'checked' : ''} />
                <span class="mode-radio" aria-hidden="true"></span>
                <span class="mode-text"><strong>定时开始</strong><small>到指定时间才打开浏览器执行，之后仍按上面选择的发布方式继续。</small></span>
              </label>
            </div>
            ${
              isScheduledDraft
                ? `<div class="field schedule-field">
                     <label class="field-label" for="schedule-input">计划开始时间 <small>本地时间 · 至少 ${scheduleConfig.minLeadMinutes} 分钟后</small></label>
                     <input class="input" id="schedule-input" type="datetime-local" value="${esc(draft.scheduledLocal)}" min="${esc(scheduleMin)}" step="60" />
                     <p class="hint">这是本地定时：需要矩阵工坊服务和电脑保持运行，到点才会启动上传。到点后超过 ${scheduleConfig.missedGraceMinutes} 分钟仍无法执行（例如服务当时未运行或账号一直忙碌），任务会失败而不会延迟误发。最多可安排 ${scheduleConfig.maxAheadDays} 天后。</p>
                   </div>`
                : ''
            }
          </div>
        </section>

        <div class="publish-footer">
          ${ui.publishError ? `<div class="form-error" role="alert">${icon('alert')}<span>${esc(ui.publishError)}</span></div>` : ''}
          ${
            draft.submitting
              ? `<div class="upload-progress">
                   <div class="upload-progress-row"><span id="upload-progress-label">${uploadLabel}</span><span id="upload-progress-percent">${progressPercent}%</span></div>
                   <div class="upload-progress-track"><div class="upload-progress-bar" id="upload-progress-bar" style="width: ${progressPercent}%"></div></div>
                 </div>`
              : ''
          }
          <div class="publish-footer-row">
            <p class="publish-footnote">${publishFootnote}</p>
            <button class="btn btn-primary btn-lg" id="publish-submit" type="submit" ${draft.submitting ? 'disabled' : ''}>${submitLabel}</button>
          </div>
        </div>
      </form>
      <aside class="panel editor-index">
        <div class="editor-banner">${icon(draft.contentType === 'video' ? 'film' : draft.contentType === 'article' ? 'clipboard' : 'image')}<span>${esc(contentTypeName(contentType))}</span></div>
        <h2 class="panel-title">发布设置</h2>
        ${['形式与素材', '作品信息', '发布方式', '发布时间'].map((name, i) =>
          `<button type="button" data-action="jump-section" data-index="${i}"><span>0${i+1}</span>${name}${icon('next')}</button>`).join('')}
        <div class="editor-info">
          <p>已选账号 <strong>${selectedAccounts.length} 个</strong></p>
          <p>发布方式 <strong>${draft.mode === 'auto' ? '自动发布' : '确认后发布'}</strong></p>
          <p>发布时间 <strong>${isScheduledDraft ? '定时开始' : '立即开始'}</strong></p>
        </div>
        <a class="btn btn-soft" href="#/preview">${icon('film')}预览发布效果</a>
        <small>每种形式的草稿独立保留，刷新或关闭页面后清空。</small>
      </aside>
    </div>`;
}

function renderPreviewPage() {
  const draft = ui.draft;
  const contentType = draft.contentType || 'video';
  const connected = connectedAccounts(contentType);
  const selectedAccounts = connected.filter((account) => draft.accountIds.includes(account.id));
  const platformNames = [...new Set(selectedAccounts.map((account) => platformNameOf(account.platform)))];
  const targetRows = selectedAccounts.length
    ? selectedAccounts
        .map(
          (account) =>
            `<li>${platformBadge(account.platform)}<span>${esc(accountLabel(account))}</span></li>`,
        )
        .join('')
    : '<li class="preview-no-target">尚未选择发布账号，请返回新建发布页选择。</li>';
  const modeLabel = draft.mode === 'auto' ? '自动发布（默认）' : '确认后发布（可选）';
  return `
    ${pageHead(`<a class="btn btn-soft btn-sm" href="#/publish">← 返回修改</a>`)}
    <div class="preview-page">
      <section class="panel preview-page-info">
        <p class="eyebrow">BEFORE YOU PUBLISH</p>
        <h2 class="panel-title">发布摘要</h2>
        <p class="panel-sub">核对本次草稿的发布目标与排版效果；可返回继续修改，确认后再提交。</p>
        <dl class="preview-summary">
          <div><dt>发布形式</dt><dd>${esc(contentTypeName(contentType))}</dd></div>
          <div><dt>发布方式</dt><dd>${esc(modeLabel)}</dd></div>
          <div><dt>发布时间</dt><dd>${draft.scheduleMode === 'later' && draft.scheduledLocal ? esc(draft.scheduledLocal.replace('T', ' ')) : '立即开始'}</dd></div>
        </dl>
        <div class="preview-targets">
          <span class="field-label">将发布到</span>
          <ul class="preview-target-list">${targetRows}</ul>
        </div>
        <div class="preview-page-actions">
          <a class="btn btn-primary" href="#/publish">${icon('upload')}返回继续编辑</a>
        </div>
      </section>
      <div class="preview-wrap preview-page-card">
        ${renderPhonePreview(selectedAccounts[0] ?? null, platformNames)}
      </div>
    </div>`;
}

// ───────────────────────────── tasks view ───────────────────────────────────

function logRow(log) {
  return `
    <li class="log-row ${esc(log.level)}">
      <span class="log-time">${esc(formatLogTime(log.at))}</span>
      <span class="log-dot" aria-hidden="true"></span>
      <span class="log-text">${esc(log.message)}</span>
    </li>`;
}

function taskCard(task) {
  const status = taskStatusMeta(task.status);
  const account = ui.state.accounts.find((item) => item.id === task.accountId);
  const contentType = task.contentType || 'video';
  const images = Array.isArray(task.images) ? task.images : [];
  const mediaMeta =
    contentType === 'video'
      ? `${task.videoName} · ${formatBytes(task.videoSize)}`
      : contentType === 'image_text'
        ? `${images.length} 张图片 · ${formatBytes(images.reduce((sum, image) => sum + (Number(image.size) || 0), 0))}`
        : images[0]
          ? `封面 ${images[0].name} · ${formatBytes(images[0].size)}`
          : '公众号封面';
  const cancelable = CANCELLABLE_TASK_STATUSES.includes(task.status);
  const retryable = task.status === 'failed' || task.status === 'canceled';
  const expanded = ui.expandedTaskId === task.id;
  const modeLabel = task.mode === 'auto' ? '全自动发布' : '确认后发布';
  const actions = [];
  if (task.status === 'awaiting_confirm') {
    actions.push(`<button class="btn btn-primary btn-sm" type="button" data-action="confirm-task" data-id="${task.id}">${icon('check')}确认发布</button>`);
  }
  if (retryable) {
    actions.push(`<button class="btn btn-soft btn-sm" type="button" data-action="retry-task" data-id="${task.id}">${icon('refresh')}重试</button>`);
  }
  if (cancelable) {
    actions.push(`<button class="btn btn-ghost btn-sm" type="button" data-action="cancel-task" data-id="${task.id}">取消任务</button>`);
  }
  if (task.status === 'published' && !task.withdrawnAt) {
    actions.push(
      `<button class="btn btn-danger-ghost btn-sm" type="button" data-action="withdraw-task" data-id="${task.id}" ${task.withdrawing ? 'disabled' : ''}>${
        task.withdrawing ? '<span class="spinner" aria-hidden="true"></span>正在撤销…' : '撤销作品'
      }</button>`,
    );
  }
  if (task.resultUrl) {
    actions.push(`<a class="btn btn-soft btn-sm" href="${esc(task.resultUrl)}" target="_blank" rel="noopener noreferrer">${icon('external')}打开作品管理</a>`);
  }
  if (task.hasScreenshot && task.screenshotUrl) {
    actions.push(`<a class="btn btn-ghost btn-sm" href="${esc(task.screenshotUrl)}" target="_blank" rel="noopener noreferrer">查看失败截图</a>`);
  }
  actions.push(
    `<button class="btn btn-ghost btn-sm task-log-toggle" type="button" data-action="toggle-logs" data-id="${task.id}" aria-expanded="${expanded}">${expanded ? '收起日志' : '查看日志'}</button>`,
  );

  let logsHtml = '';
  if (expanded) {
    const logs = ui.logs.get(task.id);
    logsHtml = `
      <div class="logs-panel">
        <div class="logs-head">
          <span>执行日志</span>
          <button class="link-btn" type="button" data-action="refresh-logs" data-id="${task.id}" ${ui.logsLoading.has(task.id) ? 'disabled' : ''}>${ui.logsLoading.has(task.id) ? '刷新中…' : '刷新日志'}</button>
        </div>
        ${
          logs && logs.length
            ? `<ol class="log-list">${logs.map(logRow).join('')}</ol>`
            : `<p class="logs-empty">${ui.logsLoading.has(task.id) ? '正在加载日志…' : '暂无日志'}</p>`
        }
      </div>`;
  }

  return `
    <article class="task-card is-${esc(task.status)} ${task.status === 'awaiting_confirm' ? 'is-awaiting' : ''}" data-task-id="${task.id}">
      <div class="task-top">
        <div class="task-badges">
          ${statusPill(status.label, status.cls)}
          ${platformBadge(task.platform ?? account?.platform ?? 'douyin')}
          <span class="mode-tag content-type-tag">${esc(contentTypeName(contentType))}</span>
          <span class="mode-tag">${modeLabel}</span>
          ${task.withdrawnAt ? '<span class="mode-tag withdraw-tag">已撤销</span>' : ''}
        </div>
        <time class="task-time" datetime="${esc(task.createdAt)}" title="${esc(formatAbsolute(task.createdAt))}">${esc(formatRelative(task.createdAt))}</time>
      </div>
      <h3 class="task-title">${esc(task.title)}</h3>
      <p class="task-meta">
        <span>${esc(accountLabel(account))}</span><span class="meta-dot">·</span>
        <span>${esc(mediaMeta)}</span>
        ${task.scheduledAt ? `<span class="meta-dot">·</span><span class="schedule-meta">计划 ${esc(formatDateTime(task.scheduledAt))}</span>` : ''}
      </p>
      ${task.message ? `<p class="task-message">${esc(task.message)}</p>` : ''}
      ${task.withdrawError && !String(task.message || '').includes(task.withdrawError) ? `<p class="task-message task-withdraw-error">撤销失败：${esc(task.withdrawError)}</p>` : ''}
      <div class="task-actions">${actions.join('')}</div>
      ${logsHtml}
    </article>`;
}

function saveTaskFilters() {
  const query = new URLSearchParams({ status: ui.filter, platform: ui.platformFilter });
  history.replaceState(null, '', `#/tasks?${query}`);
}

function renderTasks() {
  const tasks = ui.state.tasks;
  if (ui.expandedTaskId && !tasks.some((task) => task.id === ui.expandedTaskId)) ui.expandedTaskId = null;

  if (tasks.length === 0) {
    return `
      ${pageHead()}
      <section class="panel">
        ${emptyState({
          iconName: 'clipboard',
          title: '还没有发布任务',
          text: '创建一条发布任务后，上传进度、等待确认的状态和每一步日志都会出现在这里。',
          actionHtml: `<a class="btn btn-primary" href="#/publish">${icon('plus')}新建发布</a>`,
        })}
      </section>`;
  }

  const activeFilter = FILTERS.find((filter) => filter.key === ui.filter) ?? FILTERS[0];
  const platformFilter = ui.platformFilter || 'all';
  const platformTasks =
    platformFilter === 'all' ? tasks : tasks.filter((task) => (task.platform ?? 'douyin') === platformFilter);
  const filtered = platformTasks.filter(activeFilter.match);
  const chips = FILTERS.map((filter) => {
    const count = platformTasks.filter(filter.match).length;
    return `<button class="filter-chip ${filter.key === activeFilter.key ? 'active' : ''}" type="button" data-action="filter-tasks" data-filter="${filter.key}" aria-pressed="${filter.key === activeFilter.key}">${filter.label}<span class="filter-count">${count}</span></button>`;
  }).join('');
  const platformOptions = [`<option value="all" ${platformFilter === 'all' ? 'selected' : ''}>全部平台</option>`]
    .concat(
      Object.values(ui.state.app.platforms ?? {}).map(
        (meta) =>
          `<option value="${esc(meta.id)}" ${platformFilter === meta.id ? 'selected' : ''}>${esc(meta.name)}</option>`,
      ),
    )
    .join('');

  const list = filtered.length
    ? `<div class="task-list ${ui.dense ? 'dense' : ''}">${filtered.map(taskCard).join('')}</div>`
    : `<section class="panel">${emptyState({
        iconName: 'clipboard',
        title: '这个分类下还没有任务',
        text: '换一个筛选条件看看，或者新建一条发布。',
        actionHtml: `<button class="btn btn-ghost btn-sm" type="button" data-action="reset-filters" data-filter="all">查看全部任务</button>`,
        compact: true,
      })}</section>`;

  return `
    ${pageHead(`<a class="btn btn-primary" href="#/publish">${icon('plus')}新建发布</a>`)}
    <div class="task-toolbar">
      <div class="task-toolbar-left">
        <select class="select task-platform-select" id="task-platform-filter" aria-label="按平台筛选任务">${platformOptions}</select>
        <div class="filter-bar" role="group" aria-label="任务筛选">${chips}</div>
      </div>
      <button class="tool density" data-action="density" aria-label="紧凑列表" aria-pressed="${ui.dense}" title="${ui.dense ? '切换到大卡片' : '切换到紧凑列表'}">${icon(ui.dense?'grid':'list')}</button>
    </div>
    ${list}`;
}

// ───────────────────────────── rendering & navigation ───────────────────────

function renderNoState() {
  return `
    ${pageHead()}
    <section class="panel">
      ${emptyState({
        iconName: 'alert',
        title: '暂时连接不上本地服务',
        text: `${ui.stateError || '无法连接本地服务'}。请确认终端里的 npm start 仍在运行，然后点击重试。`,
        actionHtml: `<button class="btn btn-primary" type="button" data-action="refresh-state">${icon('refresh')}重新连接</button>`,
      })}
    </section>`;
}

function setupToolbar() {
  const bar = document.getElementById('toolbar');
  const tool = (name, label, glyph) => `<button class="tool" id="${name}" title="${label}" aria-label="${label}">${icon(glyph)}</button>`;
  bar.innerHTML = `${tool('collapse','收起侧栏','collapse')}
    <div class="crumb"><a href="#/dashboard">工作空间</a>${icon('next')}<strong id="crumb-current"></strong></div>
    <div class="toolbar-tools">
      <button id="find" aria-label="搜索页面、账号和任务">${icon('search')}<span>搜索任务、账号…</span><kbd>Ctrl K</kbd></button>
      <button data-action="refresh-state" class="tool" title="刷新数据" aria-label="刷新数据">${icon('refresh')}</button>
      ${tool('theme','切换主题','moon')}
    </div>`;
  const root = document.documentElement;
  const theme = document.getElementById('theme');
  const collapse = document.getElementById('collapse');
  function sync() {
    const dark = root.dataset.theme === 'dark';
    theme.innerHTML = icon(dark ? 'sun' : 'moon');
    theme.title = dark ? '使用浅色主题' : '使用深色主题';
    theme.setAttribute('aria-label', theme.title);
    collapse.title = root.dataset.rail === 'mini' ? '展开侧栏' : '收起侧栏';
    collapse.setAttribute('aria-label',collapse.title);
    collapse.setAttribute('aria-expanded',String(root.dataset.rail !== 'mini'));
  }
  function toggle(key,on,off) {
    const value = root.dataset[key] === on ? off : on;
    root.dataset[key] = value;
    try { localStorage.setItem('flowdeck.'+key,value); } catch { /* private browsing */ }
    sync();
  }
  theme.onclick = () => toggle('theme','dark','light');
  collapse.onclick = () => toggle('rail','mini','full');
  sync();

  const dialog = document.getElementById('finder');
  dialog.innerHTML = `<label>${icon('search')}<input id="lookup" type="search" autocomplete="off" placeholder="输入任务标题、账号或页面名称" aria-label="搜索工作空间"><kbd>Esc</kbd></label>
    <div id="results"></div><footer>↑ ↓ 选择　 Enter 打开　 Esc 关闭</footer>`;
  const input = dialog.querySelector('input');
  const results = dialog.querySelector('#results');
  let active = 0;
  function list() {
    const query = input.value.trim().toLowerCase();
    const matches = (text) => text.toLowerCase().includes(query);
    const entries = Object.entries(ROUTES).filter(([,meta])=>matches(meta.title)).map(([id,meta])=>[id,meta.title,'页面','grid']);
    for (const a of ui.state?.accounts ?? []) {
      if (matches(a.name + platformNameOf(a.platform))) entries.push(['logins?account='+encodeURIComponent(a.id), a.name,platformNameOf(a.platform),'users']);
    }
    for (const task of ui.state?.tasks ?? []) {
      if (matches(task.title + platformNameOf(task.platform))) entries.push(['tasks?task='+encodeURIComponent(task.id), task.title,taskStatusMeta(task.status).label,'clipboard']);
    }
    results.innerHTML = entries.map(([link,title,tag,glyph])=>`<a href="#/${esc(link)}">${icon(glyph)}<span>${esc(title)}</span><small>${esc(tag)}</small></a>`).join('') ||
      '<p>没有匹配项，请换个关键词。</p>';
    active = 0;
    results.firstElementChild?.classList.add('highlight');
    results.scrollTop = 0;
  }
  function open() {
    if (dialogEl.open || dialog.open) return;
    input.value = '';
    list();
    dialog.showModal();
    input.focus();
  }
  document.getElementById('find').onclick = open;
  input.oninput = list;
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      open();
    }
  });
  dialog.addEventListener('click',event=>{
    const link = event.target.closest('a');
    if (link) {
      dialog.close();
      if (location.hash === link.hash) navigate();
    } else if (event.target === dialog) dialog.close();
  });
  input.addEventListener('keydown',event=>{
    const rows = results.querySelectorAll('a');
    if (!rows.length || event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      rows[active].click();
      return;
    }
    if (!['ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    rows[active].classList.remove('highlight');
    active = (active + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    rows[active].classList.add('highlight');
    rows[active].scrollIntoView({block:'nearest'});
  });
}

function updateNav() {
  const crumb = document.getElementById('crumb-current');
  if (crumb.textContent !== ROUTES[ui.route].title) crumb.textContent = ROUTES[ui.route].title;
  const navRoute = ['logins', 'account-create'].includes(ui.route)
    ? 'accounts'
    : ui.route === 'preview'
      ? 'publish'
      : ui.route;
  document.querySelectorAll('[data-route-link]').forEach((link) => {
    const active = link.dataset.routeLink === navRoute;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  const label = document.getElementById('service-label');
  const status = ui.stateError ? '本地服务断开' : '本地服务运行中';
  label.parentElement.title = status;
  if (label.textContent !== status) label.textContent = status;
  label.parentElement.classList.toggle('offline', Boolean(ui.stateError));
  const countEl = document.getElementById('nav-task-count');
  if (countEl) {
    const pending = ui.state
      ? (ui.state.stats.active || 0) + (ui.state.stats.awaitingConfirm || 0) + (ui.state.stats.scheduled || 0)
      : 0;
    countEl.hidden = pending === 0;
    if (countEl.textContent !== String(pending)) countEl.textContent = String(pending);
  }
  const versionEl = document.getElementById('sidebar-version');
  if (ui.state && versionEl.textContent !== `v${ui.state.app.version}`) versionEl.textContent = `v${ui.state.app.version}`;
  const title = `${ROUTES[ui.route].title} · 矩阵工坊`;
  if (document.title !== title) document.title = title;
}

const screens = {
  dashboard: renderDashboard, accounts: renderAccounts, logins: renderAccountLogins,
  'account-create': renderAccountCreate, publish: renderPublish, preview: renderPreviewPage,
  guide: renderGuidePage, metrics: renderMetrics, tasks: renderTasks,
};

// Preserve unchanged controls, media and scrollable panels during polling.
// Task IDs prevent an insertion at the top from repurposing a focused action.
function patchNode(current, next) {
  if (current.isEqualNode(next)) return;
  if (current.nodeName !== next.nodeName) {
    current.replaceWith(next);
    return;
  }
  if (current.nodeType !== Node.ELEMENT_NODE) {
    current.nodeValue = next.nodeValue;
    return;
  }
  if (current.id !== next.id || current.dataset.taskId !== next.dataset.taskId ||
      current.dataset.id !== next.dataset.id || current.dataset.action !== next.dataset.action) {
    current.replaceWith(next);
    return;
  }
  for (const name of current.getAttributeNames()) {
    if (!next.hasAttribute(name)) current.removeAttribute(name);
  }
  for (const {name, value} of next.attributes) {
    if (current.getAttribute(name) !== value) current.setAttribute(name, value);
  }
  const children = Array.from(next.childNodes);
  children.forEach((child, i) => {
    const old = current.childNodes[i];
    if (old) patchNode(old, child);
    else current.append(child);
  });
  while (current.childNodes.length > children.length) current.lastChild.remove();
}

function renderNow(signature = stateSignature()) {
  const routeChanged = viewEl.dataset.screen !== ui.route;
  const html = ui.state ? screens[ui.route]() : renderNoState();
  const template = document.createElement('template');
  template.innerHTML = `<div class="view-inner">${html}</div>`;
  const content = template.content.firstElementChild;
  if (routeChanged) {
    viewEl.dataset.screen = ui.route;
    viewEl.replaceChildren(content);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      content.animate([{ opacity: .55, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }],
        { duration: 180, easing: 'cubic-bezier(.2,.75,.25,1)' });
    }
  } else {
    patchNode(viewEl.firstElementChild, content);
    // A user-edited control's live value can differ from its HTML attribute.
    for (const input of viewEl.querySelectorAll('input, textarea, select')) {
      if (input.type === 'file') continue;
      if (input.type === 'checkbox' || input.type === 'radio') input.checked = input.defaultChecked;
      else if (input.tagName === 'SELECT') {
        const option = input.querySelector('[selected]');
        if (option) input.value = option.value;
      } else if (input.value !== input.defaultValue) input.value = input.defaultValue;
    }
  }
  updateNav();
  ui.lastSignature = signature;
  ui.lastError = ui.stateError || '';
}

let editorScroll = 0;
function navigate() {
  const [raw, query] = location.hash.replace(/^#\/?/, '').split('?');
  const route = Object.hasOwn(ROUTES, raw) ? raw : 'dashboard';
  const previous = ui.route;
  const params = new URLSearchParams(query);
  if (previous === 'publish') editorScroll = window.scrollY;
  ui.route = route;
  ui.expandedTaskId = null;
  if (route === 'tasks') {
    ui.filter = FILTERS.find(f => f.key === params.get('status'))?.key ?? 'all';
    ui.platformFilter = Object.hasOwn(platformSymbols, params.get('platform')) ? params.get('platform') : 'all';
  }
  if (route === 'account-create' && Object.hasOwn(platformSymbols, params.get('platform'))) {
    ui.newAccount.platform = params.get('platform');
  }
  if (raw !== route || !location.hash.startsWith('#/')) history.replaceState(null, '', `#/${route}`);
  renderNow();
  const taskId = route === 'tasks' && params.get('task');
  const accountId = route === 'logins' && params.get('account');
  const destination = accountId ? viewEl.querySelector(`[data-account-id="${CSS.escape(accountId)}"]`) : taskId && viewEl.querySelector(`[data-task-id="${CSS.escape(taskId)}"]`);
  if (destination) {
    destination.scrollIntoView({ block: 'center', behavior: 'instant' });
    destination.tabIndex = -1;
    destination.focus({ preventScroll: true });
  } else {
    window.scrollTo({ top: previous === 'preview' && route === 'publish' ? editorScroll : 0, behavior: 'instant' });
    viewEl.querySelector('h1')?.focus({ preventScroll: true });
  }
}
history.scrollRestoration = 'manual';
window.addEventListener('hashchange', navigate);

// ───────────────────────────── composer helpers ─────────────────────────────

function updateComposerLive() {
  const state = ui.state;
  if (!state) return;
  const limits = effectiveContentLimits();
  const draft = ui.draft;

  const titleCounter = document.getElementById('title-counter');
  if (titleCounter) {
    const length = charLength(draft.title);
    titleCounter.textContent = `${length}/${limits.title}`;
    titleCounter.classList.toggle('over', length > limits.title);
  }

  const tagLine = parseTagsClient(draft.tags).map((tag) => `#${tag}`).join(' ');
  const descText = draft.description.trim();
  const used = charLength(descText) + (tagLine ? charLength(tagLine) + (descText ? 1 : 0) : 0);
  const descCounter = document.getElementById('desc-counter');
  if (descCounter) {
    descCounter.textContent = `${used}/${limits.description}`;
    descCounter.classList.toggle('over', used > limits.description);
  }

  const tagPreview = document.getElementById('tag-preview');
  if (tagPreview) tagPreview.innerHTML = renderTagChips(draft.tags);

  const pvTitle = document.getElementById('pv-title');
  if (pvTitle) {
    const value = draft.title.trim();
    pvTitle.textContent = value || '作品标题会显示在这里';
    pvTitle.classList.toggle('is-placeholder', !value);
  }
  const pvDesc = document.getElementById('pv-desc');
  if (pvDesc) {
    const value = draft.description.trim();
    pvDesc.textContent = value || '作品简介会显示在这里…';
    pvDesc.classList.toggle('is-placeholder', !value);
  }
  const pvTags = document.getElementById('pv-tags');
  if (pvTags) pvTags.innerHTML = renderPreviewTags(draft.tags);
}

function updateUploadProgress(progress) {
  const percent = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  const bar = document.getElementById('upload-progress-bar');
  if (bar) bar.style.width = `${percent}%`;
  const percentLabel = document.getElementById('upload-progress-percent');
  if (percentLabel) percentLabel.textContent = `${percent}%`;
  const label = document.getElementById('upload-progress-label');
  const noun = ui.draft.contentType === 'video' ? '视频' : ui.draft.contentType === 'article' ? '封面' : '图片';
  if (label) {
    label.textContent =
      progress >= 1 ? '上传完成，等待本地服务处理…' : progress > 0 ? `正在上传${noun} ${percent}%` : '正在准备上传…';
  }
}

function revokeDraftPreview() {
  if (ui.draft.previewUrl) {
    URL.revokeObjectURL(ui.draft.previewUrl);
    ui.draft.previewUrl = null;
  }
}

function revokeImagePreviews() {
  for (const item of ui.draft.imageItems ?? []) {
    try {
      URL.revokeObjectURL(item.url);
    } catch {
      // best effort
    }
  }
  ui.draft.imageItems = [];
}

function resetDraft() {
  revokeDraftPreview();
  revokeImagePreviews();
  ui.draft = createDraft();
  ui.publishError = '';
}

function handleSelectedFile(file) {
  if (!file || ui.draft.submitting || !ui.state || ui.draft.contentType !== 'video') return;
  const ext = `.${file.name.split('.').pop().toLowerCase()}`;
  const app = ui.state.app;
  if (!app.allowedVideoExtensions.includes(ext)) {
    toast(`仅支持 ${app.allowedVideoExtensions.join(' / ')} 格式的视频。`, 'error');
    return;
  }
  if (file.size <= 0) {
    toast('这个视频文件是空的，请重新选择。', 'error');
    return;
  }
  if (file.size > app.maxUploadMb * 1024 * 1024) {
    toast(`视频有 ${formatBytes(file.size)}，超过了 ${app.maxUploadMb} MB 的限制。`, 'error');
    return;
  }
  revokeDraftPreview();
  ui.draft.file = file;
  ui.draft.previewUrl = URL.createObjectURL(file);
  ui.publishError = '';
  renderNow();
}

function clearSelectedFile() {
  if (ui.draft.submitting) return;
  revokeDraftPreview();
  ui.draft.file = null;
  renderNow();
}

function imageFileError(file) {
  const app = ui.state.app;
  const ext = `.${file.name.split('.').pop().toLowerCase()}`;
  const allowed = app.allowedImageExtensions ?? [];
  if (!allowed.includes(ext)) {
    return `仅支持 ${allowed.join(' / ')} 格式的图片。`;
  }
  if (file.size <= 0) return '这个图片文件是空的，请重新选择。';
  if (file.size > (app.maxImageMb ?? 20) * 1024 * 1024) {
    return `图片有 ${formatBytes(file.size)}，超过单张 ${app.maxImageMb ?? 20} MB 的限制。`;
  }
  return '';
}

function handleSelectedImages(fileList) {
  if (!fileList || ui.draft.submitting || !ui.state) return;
  const contentType = ui.draft.contentType;
  if (contentType === 'video') return;
  const files = Array.from(fileList);
  if (files.length === 0) return;
  const maxImages = maxImagesForContentType(contentType);

  if (contentType === 'article') {
    const file = files[0];
    const error = imageFileError(file);
    if (error) {
      toast(error, 'error');
      return;
    }
    revokeImagePreviews();
    ui.draft.imageItems = [{ file, url: URL.createObjectURL(file) }];
    ui.publishError = '';
    renderNow();
    return;
  }

  const existing = ui.draft.imageItems ?? [];
  let remaining = Math.max(0, maxImages - existing.length);
  let ignored = false;
  for (const file of files) {
    if (remaining <= 0) {
      ignored = true;
      break;
    }
    const error = imageFileError(file);
    if (error) {
      toast(error, 'error');
      continue;
    }
    existing.push({ file, url: URL.createObjectURL(file) });
    remaining -= 1;
  }
  if (ignored) toast(`最多选择 ${maxImages} 张图片，多余的已忽略。`, 'error');
  ui.publishError = '';
  renderNow();
}

function clearSelectedImages() {
  if (ui.draft.submitting) return;
  revokeImagePreviews();
  renderNow();
}

// Files and object URLs live only in this tab. Keep a separate draft per format.
const otherDrafts = new Map();
function setContentType(contentType) {
  if (ui.draft.submitting || contentType === ui.draft.contentType) return;
  if (!Object.hasOwn(ui.state.app.contentTypes, contentType)) return;
  const previous = ui.draft;
  otherDrafts.set(previous.contentType, previous);
  ui.draft = otherDrafts.get(contentType) ?? {
    ...createDraft(), contentType, mode: previous.mode,
    accountIds: previous.accountIds.filter(id => connectedAccounts(contentType).some(a => a.id === id)),
  };
  otherDrafts.delete(contentType);
  ui.publishError = '';
  renderNow();
}

function showFieldError(id, message) {
  const target = document.getElementById(id);
  if (!target) return;
  const error = document.createElement('div');
  error.className = 'form-error';
  error.id = 'field-error';
  error.setAttribute('role', 'alert');
  error.textContent = message;
  target.closest('.field').append(error);
  target.setAttribute('aria-invalid', 'true');
  target.setAttribute('aria-describedby', error.id);
  if (id === 'account-picker') target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'center', behavior: 'instant' });
}

function clearFieldError() {
  const invalid = viewEl.querySelector('[aria-invalid="true"]');
  invalid?.removeAttribute('aria-invalid');
  invalid?.removeAttribute('aria-describedby');
  document.getElementById('field-error')?.remove();
}

async function handlePublishSubmit() {
  if (ui.draft.submitting || !ui.state) return;
  clearFieldError();
  ui.publishError = '';
  viewEl.querySelector('.publish-footer .form-error')?.remove();
  const draft = ui.draft;
  const stateApp = ui.state.app;
  const limits = effectiveContentLimits();
  const publishAccounts = connectedAccounts(draft.contentType).filter((item) => draft.accountIds.includes(item.id));
  if (publishAccounts.length === 0) {
    return showFieldError('account-picker', '请至少勾选一个已连接的发布账号。');
  }
  const busyAccount = publishAccounts.find((item) => item.activity);
  if (draft.scheduleMode !== 'later' && busyAccount) {
    return showFieldError('account-picker', `账号「${busyAccount.name}」正在执行其他操作。请等待它空闲后选择「立即开始」，或把发布时间改为「定时开始」。`);
  }
  if (!draft.title.trim()) {
    return showFieldError('title-input', '请先填写标题。');
  }
  if (charLength(draft.title.trim()) > limits.title) {
    return showFieldError('title-input', `标题不能超过 ${limits.title} 个字符。`);
  }
  const tags = parseTagsClient(draft.tags);
  if (tags.length > limits.tags) {
    return showFieldError('tags-input', `最多添加 ${limits.tags} 个话题，当前有 ${tags.length} 个。`);
  }
  if (tags.some(tag => charLength(tag) > limits.tagLength)) {
    return showFieldError('tags-input', `每个话题最多 ${limits.tagLength} 个字符。`);
  }
  const copy = [draft.description.trim(), tags.map(tag => '#' + tag).join(' ')].filter(Boolean).join('\n');
  if (charLength(copy) > limits.description) {
    const label = draft.contentType === 'article' ? '文章正文' : '简介和话题合计';
    return showFieldError('desc-input', `${label}不能超过 ${limits.description} 个字符。`);
  }
  if (draft.contentType === 'video') {
    if (!draft.file) {
      return showFieldError('dropzone', '请先选择要发布的视频文件。');
    }
  } else {
    const imageItems = Array.isArray(draft.imageItems) ? draft.imageItems : [];
    const maxImages = maxImagesForContentType(draft.contentType);
    if (draft.contentType === 'article') {
      if (imageItems.length !== 1) {
        return showFieldError('dropzone', '请先选择 1 张公众号封面图。');
      }
    } else if (imageItems.length === 0) {
      return showFieldError('dropzone', '请先选择要发布的小红书笔记图片。');
    } else if (imageItems.length > maxImages) {
      return showFieldError('dropzone', `最多选择 ${maxImages} 张图片。`);
    }
  }

  let scheduledAt = null;
  if (draft.scheduleMode === 'later') {
    const scheduleConfig = stateApp.schedule ?? { minLeadMinutes: 1, maxAheadDays: 365 };
    const date = new Date(draft.scheduledLocal);
    if (!draft.scheduledLocal || Number.isNaN(date.getTime())) {
      return showFieldError('schedule-input', '请选择有效的计划开始时间。');
    }
    if (date.getTime() < Date.now() + scheduleConfig.minLeadMinutes * 60_000) {
      return showFieldError('schedule-input', `计划开始时间至少需要晚于当前时间 ${scheduleConfig.minLeadMinutes} 分钟，请重新选择。`);
    }
    if (date.getTime() > Date.now() + scheduleConfig.maxAheadDays * 86_400_000) {
      return showFieldError('schedule-input', `计划开始时间不能超过 ${scheduleConfig.maxAheadDays} 天后，请重新选择。`);
    }
    scheduledAt = date.toISOString();
  }

  ui.publishError = '';
  const formData = new FormData();
  formData.append('accountIds', JSON.stringify(publishAccounts.map((item) => item.id)));
  formData.append('contentType', draft.contentType);
  formData.append('title', draft.title);
  formData.append('description', draft.description);
  formData.append('tags', draft.tags);
  formData.append('mode', draft.mode);
  if (scheduledAt) formData.append('scheduledAt', scheduledAt);
  if (draft.contentType === 'video') {
    formData.append('video', draft.file, draft.file.name);
  } else {
    for (const item of draft.imageItems) formData.append('images', item.file, item.file.name);
  }

  draft.submitting = true;
  draft.uploadProgress = 0;
  renderNow();
  try {
    const uploadResult = await uploadTaskWithProgress(formData, (progress) => {
      ui.draft.uploadProgress = progress;
      updateUploadProgress(progress);
    });
    const createdCount = Array.isArray(uploadResult?.tasks) ? uploadResult.tasks.length : publishAccounts.length;
    resetDraft();
    ui.filter = 'all';
    ui.platformFilter = 'all';
    let successMessage = '内容已保存并加入发布队列。';
    if (scheduledAt) {
      successMessage =
        createdCount > 1
          ? `已创建 ${createdCount} 条定时任务，将在 ${formatScheduledDateTime(scheduledAt)} 自动开始。`
          : `定时任务已保存，将在 ${formatScheduledDateTime(scheduledAt)} 自动开始。`;
    } else if (createdCount > 1) {
      successMessage = `已创建 ${createdCount} 条分发任务并加入发布队列。`;
    }
    toast(successMessage, 'success');
    await refreshState();
    if (window.location.hash === '#/tasks') renderNow();
    else window.location.hash = '#/tasks';
  } catch (error) {
    ui.draft.submitting = false;
    ui.draft.uploadProgress = null;
    ui.publishError = error?.message || '上传失败，请重试。';
    await refreshState();
    renderNow();
  }
}

async function handleAddAccount() {
  if (ui.accountSubmitting) return;
  clearFieldError();
  if (!ui.newAccount.name.trim()) {
    return showFieldError('new-account-name', '请先给账号起个名字。');
  }
  ui.accountSubmitting = true;
  renderNow();
  try {
    const chosenPlatform = ui.newAccount.platform;
    const chosenPlatformName = platformNameOf(chosenPlatform);
    await api('/api/accounts', { method: 'POST', body: ui.newAccount });
    ui.newAccount = { name: '', note: '', platform: chosenPlatform };
    toast(`账号已添加。点击「扫码登录」连接${chosenPlatformName}。`, 'success');
    await refreshState();
    // The create-account form is its own page; after success go straight to
    // the login-info grid so the new account can be logged in immediately.
    window.location.hash = '#/logins';
  } catch (error) {
    toast(error.message || '添加账号失败，请重试。', 'error');
  } finally {
    ui.accountSubmitting = false;
    renderNow();
  }
}

// ───────────────────────────── task actions ─────────────────────────────────

async function loadLogs(taskId) {
  if (ui.logsLoading.has(taskId)) return;
  ui.logsLoading.add(taskId);
  if (ui.expandedTaskId === taskId) renderNow();
  try {
    const data = await api(`/api/tasks/${encodeURIComponent(taskId)}/logs`);
    ui.logs.set(taskId, Array.isArray(data?.logs) ? data.logs : []);
  } catch (error) {
    ui.logs.set(taskId, [
      { id: 0, at: new Date().toISOString(), level: 'error', message: `加载日志失败：${error?.message || '未知错误'}` },
    ]);
  } finally {
    ui.logsLoading.delete(taskId);
  }
  if (ui.expandedTaskId === taskId) renderNow();
}

async function toggleLogs(taskId) {
  if (ui.expandedTaskId === taskId) {
    ui.expandedTaskId = null;
    renderNow();
    return;
  }
  ui.expandedTaskId = taskId;
  ui.logs.delete(taskId);
  renderNow();
  await loadLogs(taskId);
}

async function simpleAction(button, callback) {
  if (button) button.disabled = true;
  try {
    await callback();
  } catch (error) {
    toast(error?.message || '操作失败，请重试。', 'error');
  } finally {
    await refreshState();
    renderNow();
  }
}

async function handleAction(button) {
  const action = button.dataset.action;
  const id = button.dataset.id;
  if (!action) return;

  if (action === 'skip') {
    viewEl.querySelector('h1')?.focus();
    return;
  }
  if (action === 'jump-section') {
    const section = viewEl.querySelectorAll('.form-section')[Number(button.dataset.index)];
    section.tabIndex = -1;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    return;
  }
  if (action === 'period') {
    ui.days = Number(button.dataset.days) === 30 ? 30 : 7;
    renderNow();
    return;
  }
  if (action === 'density') {
    ui.dense = !ui.dense;
    renderNow();
    return;
  }
  if (action === 'refresh-state') {
    button.disabled = true;
    await refreshState();
    button.disabled = false;
    renderNow();
    toast(ui.stateError || '数据已刷新', ui.stateError ? 'error' : 'success');
    return;
  }
  if (action === 'sync-metrics') {
    const payload = {};
    if (button.dataset.platform) payload.platform = button.dataset.platform;
    await simpleAction(button, async () => {
      await api('/api/metrics/sync', { method: 'POST', body: payload });
      toast('已开始同步作品数据，请稍候…', 'info');
    });
    return;
  }
  if (action === 'clear-file') {
    clearSelectedFile();
    return;
  }
  if (action === 'clear-images') {
    clearSelectedImages();
    return;
  }
  if (action === 'remove-image') {
    if (ui.draft.submitting) return;
    const index = Number(button.dataset.index);
    if (Number.isInteger(index) && index >= 0 && index < (ui.draft.imageItems?.length ?? 0)) {
      const [removed] = ui.draft.imageItems.splice(index, 1);
      try {
        URL.revokeObjectURL(removed.url);
      } catch {
        // best effort
      }
      renderNow();
    }
    return;
  }
  if (action === 'filter-tasks' || action === 'reset-filters') {
    if (action === 'reset-filters') ui.platformFilter = 'all';
    ui.filter = button.dataset.filter || 'all';
    saveTaskFilters();
    renderNow();
    return;
  }
  if (action === 'toggle-logs' && id) {
    await toggleLogs(id);
    return;
  }
  if (action === 'refresh-logs' && id) {
    await loadLogs(id);
    return;
  }
  if (action === 'login-account' && id) {
    await simpleAction(button, async () => {
      await api(`/api/accounts/${encodeURIComponent(id)}/login`, { method: 'POST' });
      toast('登录窗口已打开，请切换到 Edge 完成扫码或手机号登录。', 'info');
    });
    return;
  }
  if (action === 'check-account' && id) {
    await simpleAction(button, async () => {
      await api(`/api/accounts/${encodeURIComponent(id)}/check`, { method: 'POST' });
      toast('正在打开浏览器检查登录状态，请稍候…', 'info');
    });
    return;
  }
  if (action === 'stop-account' && id) {
    await simpleAction(button, async () => {
      await api(`/api/accounts/${encodeURIComponent(id)}/stop`, { method: 'POST' });
      toast('已停止当前操作，浏览器窗口会关闭。', 'info');
    });
    return;
  }
  if (action === 'delete-account' && id) {
    const account = ui.state.accounts.find((item) => item.id === id);
    if (!account) return;
    const confirmed = await openConfirmDialog({
      title: '移除这个账号？',
      text: `将移除「${account.name}」并清除它的本地登录资料。这个操作不能撤销。`,
      note: '已发布的任务记录与素材文件不会被删除；如果账号已有发布记录，矩阵工坊会保留账号以便保留历史。',
      confirmLabel: '确认移除',
      cancelLabel: '保留账号',
      tone: 'danger',
      iconName: 'trash',
    });
    if (!confirmed) return;
    await simpleAction(button, async () => {
      await api(`/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast('账号已移除，本地登录资料已清除。', 'success');
    });
    return;
  }
  if (action === 'confirm-task' && id) {
    const task = ui.state.tasks.find((item) => item.id === id);
    if (!task) return;
    const account = ui.state.accounts.find((item) => item.id === task.accountId);
    const confirmed = await openConfirmDialog({
      title: `确认发布${
        task.contentType === 'image_text' ? '这篇小红书图文' : task.contentType === 'article' ? '这篇公众号文章' : '这条视频'
      }？`,
      text: `将以账号「${accountLabel(account)}」发布：\n《${task.title}》\n\n请确认已在浏览器窗口中检查素材、文案${
        task.contentType === 'article' ? '和封面' : ''
      }。发布后通常无法修改或撤回。`,
      confirmLabel: '确认发布',
      cancelLabel: '再检查一下',
      iconName: 'send',
    });
    if (!confirmed) return;
    await simpleAction(button, async () => {
      await api(`/api/tasks/${encodeURIComponent(id)}/confirm`, { method: 'POST' });
      toast('已确认，正在提交发布…', 'success');
    });
    return;
  }
  if (action === 'withdraw-task' && id) {
    const task = ui.state.tasks.find((item) => item.id === id);
    if (!task || task.withdrawnAt) return;
    const confirmed = await openConfirmDialog({
      title: '撤销已发布的作品？',
      text: `矩阵工坊将打开${platformNameOf(task.platform)}的作品管理页并删除：\n《${task.title}》\n\n撤销会从平台移除该作品，通常不可恢复。目前是按标题匹配作品，若账号下有同标题作品，可能匹配到其中一条；请确认后再继续。`,
      note: '撤销过程中请保持浏览器窗口开启；完成后会把任务标记为「已撤销」。如平台不支持或页面变化，会显示撤销失败信息，请到平台管理页核实。',
      confirmLabel: '确认撤销作品',
      cancelLabel: '先不撤销',
      tone: 'danger',
      iconName: 'trash',
    });
    if (!confirmed) return;
    await simpleAction(button, async () => {
      await api(`/api/tasks/${encodeURIComponent(id)}/withdraw`, { method: 'POST' });
      toast('正在打开平台管理页撤销作品，请稍候…', 'info');
    });
    return;
  }
  if (action === 'cancel-task' && id) {
    const task = ui.state.tasks.find((item) => item.id === id);
    if (!task) return;
    const confirmed = await openConfirmDialog({
      title: '取消这个发布任务？',
      text:
        task.status === 'scheduled'
          ? '这个定时任务尚未开始，取消后到点不会执行。'
          : task.status === 'awaiting_confirm'
          ? '浏览器中的发布窗口会被关闭，已经填写的内容不会提交。'
          : '任务会停止，浏览器窗口会被关闭，当前进度不会保留。',
      confirmLabel: task.status === 'scheduled' ? '取消定时任务' : '取消任务',
      cancelLabel: '保留任务',
      tone: 'danger',
      iconName: 'x',
    });
    if (!confirmed) return;
    await simpleAction(button, async () => {
      await api(`/api/tasks/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
      toast(task.status === 'scheduled' ? '定时任务已取消，到点不会执行。' : '正在取消任务…', 'info');
    });
    return;
  }
  if (action === 'retry-task' && id) {
    const task = ui.state.tasks.find((item) => item.id === id);
    if (!task) return;
    const confirmed = await openConfirmDialog({
      title: '重新执行这条任务？',
      text: task.scheduledAt
        ? '矩阵工坊会立即重新打开浏览器，再次上传素材并执行发布流程，不保留原来的计划时间。'
        : '矩阵工坊会重新打开浏览器，再次上传素材并执行发布流程。',
      note: [
        task.scheduledAt ? '重试会立即开始执行。' : '',
        task.status === 'failed'
          ? '如果上次是在点击「发布」后才失败的，请先打开对应平台的创作者中心确认作品没有发布，避免重复发布。'
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
      confirmLabel: '确认重试',
      cancelLabel: '先不重试',
      iconName: 'refresh',
    });
    if (!confirmed) return;
    await simpleAction(button, async () => {
      await api(`/api/tasks/${encodeURIComponent(id)}/retry`, { method: 'POST' });
      toast('任务已重新加入发布队列。', 'success');
    });
  }
}

// ───────────────────────────── delegated events ─────────────────────────────

document.addEventListener('click', (event) => {
  const actionButton = event.target.closest('[data-action]');
  if (actionButton) {
    event.preventDefault();
    void handleAction(actionButton);
    return;
  }
  const dropzone = event.target.closest('#dropzone');
  if (dropzone && !dropzone.closest('button')) {
    document.getElementById(ui.draft.contentType === 'video' ? 'video-input' : 'image-input')?.click();
  }
});

viewEl.addEventListener('input', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.closest('.field')?.querySelector('#field-error')) clearFieldError();
  if (target.id === 'title-input') {
    ui.draft.title = target.value;
    updateComposerLive();
  } else if (target.id === 'desc-input') {
    ui.draft.description = target.value;
    updateComposerLive();
  } else if (target.id === 'tags-input') {
    ui.draft.tags = target.value;
    updateComposerLive();
  } else if (target.id === 'schedule-input') {
    ui.draft.scheduledLocal = target.value;
  } else if (target.id === 'new-account-name') {
    ui.newAccount.name = target.value;
  } else if (target.id === 'new-account-note') {
    ui.newAccount.note = target.value;
  } else if (target.id === 'new-account-platform') {
    ui.newAccount.platform = target.value;
  }
});

viewEl.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.id === 'metrics-filter') {
    ui.metricPlatform = target.value;
    renderNow();
  } else if (target.id === 'task-platform-filter') {
    ui.platformFilter = target.value || 'all';
    saveTaskFilters();
    renderNow();
  } else if (target.matches('input[name="publishAccounts"]')) {
    const selectedIds = new Set(ui.draft.accountIds);
    if (target.checked) selectedIds.add(target.value);
    else selectedIds.delete(target.value);
    ui.draft.accountIds = [...selectedIds];
    ui.draft.accountsTouched = true;
    renderNow();
  } else if (target.id === 'video-input') {
    const file = target.files?.[0];
    if (file) handleSelectedFile(file);
    target.value = '';
  } else if (target.id === 'image-input') {
    handleSelectedImages(target.files);
    target.value = '';
  } else if (target.matches('input[name="mode"]')) {
    ui.draft.mode = target.value === 'auto' ? 'auto' : 'confirm';
    renderNow();
  } else if (target.matches('input[name="contentType"]')) {
    setContentType(target.value);
  } else if (target.id === 'schedule-input') {
    ui.draft.scheduledLocal = target.value;
  } else if (target.matches('input[name="scheduleMode"]')) {
    ui.draft.scheduleMode = target.value === 'later' ? 'later' : 'now';
    if (ui.draft.scheduleMode === 'later' && !ui.draft.scheduledLocal) {
      ui.draft.scheduledLocal = defaultScheduledLocalValue();
    }
    renderNow();
  } else if (target.id === 'new-account-platform') {
    ui.newAccount.platform = target.value;
  }
});

viewEl.addEventListener('submit', (event) => {
  event.preventDefault();
  if (event.target.id === 'add-account-form') {
    void handleAddAccount();
  } else if (event.target.id === 'publish-form') {
    void handlePublishSubmit();
  }
});

viewEl.addEventListener('keydown', (event) => {
  const target = event.target;
  if (target?.id === 'dropzone' && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    document.getElementById(ui.draft.contentType === 'video' ? 'video-input' : 'image-input')?.click();
  }
});

let dragDepth = 0;
viewEl.addEventListener('dragenter', (event) => {
  const zone = event.target.closest?.('#dropzone');
  if (!zone) return;
  event.preventDefault();
  dragDepth += 1;
  zone.classList.add('dragover');
});

viewEl.addEventListener('dragover', (event) => {
  const zone = event.target.closest?.('#dropzone');
  if (!zone) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
});

viewEl.addEventListener('dragleave', (event) => {
  const zone = event.target.closest?.('#dropzone');
  if (!zone) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) zone.classList.remove('dragover');
});

viewEl.addEventListener('drop', (event) => {
  const zone = event.target.closest?.('#dropzone');
  if (!zone) return;
  event.preventDefault();
  dragDepth = 0;
  zone.classList.remove('dragover');
  const files = event.dataTransfer?.files;
  if (files?.length) {
    if (ui.draft.contentType === 'video') handleSelectedFile(files[0]);
    else handleSelectedImages(files);
  }
});

// The browser's default action on an accidental file drop is to navigate away.
window.addEventListener('dragover', (event) => {
  if (Array.from(event.dataTransfer?.types ?? []).includes('Files')) event.preventDefault();
});
window.addEventListener('drop', (event) => {
  if (Array.from(event.dataTransfer?.types ?? []).includes('Files')) event.preventDefault();
});
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  for (const draft of [ui.draft, ...otherDrafts.values()]) {
    if (draft.previewUrl) URL.revokeObjectURL(draft.previewUrl);
    for (const item of draft.imageItems) URL.revokeObjectURL(item.url);
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    void refreshState().then(maybeRender);
  }
});

// ───────────────────────────── boot ─────────────────────────────────────────

async function init() {
  setupToolbar();
  await refreshState();
  navigate();
  window.setTimeout(pollLoop, 1200);
}

void init();
