import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ALLOWED_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.m4v'];
const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'];

function readPackageVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
}

function parseInteger(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER, name = 'value' } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} 必须是 ${min}–${max} 之间的整数，当前为：${value}`);
  }
  return parsed;
}

function parseBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

/**
 * Load runtime configuration from environment variables, with optional overrides
 * (mainly used by tests). All relative paths are resolved against the project root
 * or the configured data directory.
 */
export function loadConfig(overrides = {}) {
  const env = { ...process.env, ...(overrides.env ?? {}) };
  const dataDir = path.resolve(overrides.dataDir ?? env.DOUFLOW_DATA_DIR ?? path.join(ROOT_DIR, 'data'));
  const maxUploadMb = parseInteger(env.DOUFLOW_MAX_UPLOAD_MB, 2048, {
    min: 1,
    max: 32768,
    name: 'DOUFLOW_MAX_UPLOAD_MB',
  });
  const maxImageMb = parseInteger(env.DOUFLOW_MAX_IMAGE_MB, 20, {
    min: 1,
    max: 128,
    name: 'DOUFLOW_MAX_IMAGE_MB',
  });

  const channelRaw = (env.DOUFLOW_BROWSER_CHANNEL ?? 'msedge').trim();
  const browserChannel = !channelRaw || channelRaw === 'default' ? undefined : channelRaw;

  const config = {
    name: '矩阵工坊',
    version: readPackageVersion(),
    rootDir: ROOT_DIR,
    publicDir: path.join(ROOT_DIR, 'public'),
    dataDir,
    dbPath: path.join(dataDir, 'douflow.sqlite'),
    profilesDir: path.join(dataDir, 'profiles'),
    uploadsDir: path.join(dataDir, 'uploads'),
    screenshotsDir: path.join(dataDir, 'screenshots'),

    host: overrides.host ?? env.HOST ?? '127.0.0.1',
    port: overrides.port ?? parseInteger(env.PORT, 3210, { min: 0, max: 65535, name: 'PORT' }),

    maxUploadMb,
    maxUploadBytes: maxUploadMb * 1024 * 1024,
    allowedVideoExtensions: ALLOWED_VIDEO_EXTENSIONS,
    maxImageMb,
    maxImageBytes: maxImageMb * 1024 * 1024,
    allowedImageExtensions: ALLOWED_IMAGE_EXTENSIONS,

    browserChannel,
    headless: overrides.headless ?? parseBool(env.DOUFLOW_HEADLESS, false),

    navigationTimeoutMs: parseInteger(env.DOUFLOW_NAVIGATION_TIMEOUT_MS, 90_000, {
      min: 5_000,
      name: 'DOUFLOW_NAVIGATION_TIMEOUT_MS',
    }),
    uploadTimeoutMs: parseInteger(env.DOUFLOW_UPLOAD_TIMEOUT_MS, 20 * 60_000, {
      min: 10_000,
      name: 'DOUFLOW_UPLOAD_TIMEOUT_MS',
    }),
    formTimeoutMs: parseInteger(env.DOUFLOW_FORM_TIMEOUT_MS, 4 * 60_000, {
      min: 10_000,
      name: 'DOUFLOW_FORM_TIMEOUT_MS',
    }),
    confirmTimeoutMs: parseInteger(env.DOUFLOW_CONFIRM_TIMEOUT_MS, 30 * 60_000, {
      min: 10_000,
      name: 'DOUFLOW_CONFIRM_TIMEOUT_MS',
    }),
    publishTimeoutMs: parseInteger(env.DOUFLOW_PUBLISH_TIMEOUT_MS, 45_000, {
      min: 5_000,
      name: 'DOUFLOW_PUBLISH_TIMEOUT_MS',
    }),
    // If Douyin asks for an SMS/security check after the publish click, give the
    // user extra time to complete it in the visible browser window.
    verificationTimeoutMs: parseInteger(env.DOUFLOW_VERIFICATION_TIMEOUT_MS, 10 * 60_000, {
      min: 10_000,
      name: 'DOUFLOW_VERIFICATION_TIMEOUT_MS',
    }),
    loginTimeoutMs: parseInteger(env.DOUFLOW_LOGIN_TIMEOUT_MS, 10 * 60_000, {
      min: 10_000,
      name: 'DOUFLOW_LOGIN_TIMEOUT_MS',
    }),
    pollIntervalMs: parseInteger(env.DOUFLOW_POLL_INTERVAL_MS, 1_000, {
      min: 100,
      max: 30_000,
      name: 'DOUFLOW_POLL_INTERVAL_MS',
    }),
    schedulerIntervalMs: parseInteger(env.DOUFLOW_SCHEDULER_INTERVAL_MS, 5_000, {
      min: 20,
      max: 3_600_000,
      name: 'DOUFLOW_SCHEDULER_INTERVAL_MS',
    }),
    missedScheduleGraceMs: parseInteger(env.DOUFLOW_MISSED_SCHEDULE_GRACE_MS, 5 * 60_000, {
      min: 100,
      max: 86_400_000,
      name: 'DOUFLOW_MISSED_SCHEDULE_GRACE_MS',
    }),
  };

  // This is a local controller with access to persistent browser sessions.
  if (!['127.0.0.1', 'localhost', '::1'].includes(config.host)) {
    throw new Error('此工作台仅供本机使用，请将 HOST 设置为 127.0.0.1、localhost 或 ::1。');
  }
  return Object.freeze(config);
}

export function ensureDataDirs(config) {
  for (const dir of [config.dataDir, config.profilesDir, config.uploadsDir, config.screenshotsDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
