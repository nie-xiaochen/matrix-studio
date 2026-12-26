import path from 'node:path';
import { createApp } from './app.js';
import { ensureDataDirs, loadConfig, ROOT_DIR } from './config.js';
import { PublishManager } from './manager.js';
import { Store } from './store.js';

try {
  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(path.join(ROOT_DIR, '.env'));
  }
} catch (error) {
  if (error?.code !== 'ENOENT') console.warn('[矩阵工坊] 读取 .env 失败（将忽略）：', error?.message ?? error);
}

const config = loadConfig();
ensureDataDirs(config);

const store = new Store(config.dbPath);
const manager = new PublishManager({ store, config });
const app = createApp({ store, manager, config });

const server = app.listen(config.port, config.host, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  const displayHost = config.host === '::1' ? '[::1]' : config.host;
  console.log('');
  console.log(`  ${config.name} v${config.version} 已启动`);
  console.log(`  控制台地址: http://${displayHost}:${port}`);
  console.log(`  数据目录:   ${config.dataDir}`);
  console.log(`  浏览器:     ${config.browserChannel ?? 'Playwright Chromium'}${config.headless ? '（无界面）' : '（有界面）'}`);

  if (manager.recoveredTasks > 0) {
    console.log(`  已恢复 ${manager.recoveredTasks} 条被上次异常退出中断的任务（已标记为可重试的失败）。`);
  }
  console.log('  按 Ctrl+C 停止服务。');
  console.log('');
});

server.on('error', (error) => {
  if (error?.code === 'EADDRINUSE') {
    console.error(`[矩阵工坊] 端口 ${config.port} 已被占用。请关闭占用该端口的程序，或在 .env 中修改 PORT。`);
  } else {
    console.error('[矩阵工坊] 服务启动失败:', error);
  }
  process.exitCode = 1;
});

let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`\n[矩阵工坊] 收到 ${signal}，正在关闭服务…`);
  manager.shutdownAll();
  server.close(() => {
    try {
      store.close();
    } catch {
      // already closed
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
