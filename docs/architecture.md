# 架构与维护

[项目首页](../README.md) · [使用指南](guide.md)

矩阵工坊由一个 Node.js 进程提供页面、管理任务并调度浏览器。前端使用原生 ES 模块，后端使用 Express、Busboy、Node.js 内置 SQLite 和 Playwright Core。

```mermaid
flowchart LR
  UI["本机浏览器"] --> API["Express 接口"]
  API --> DB[("SQLite")]
  API --> FS["本机素材目录"]
  API --> M["PublishManager"]
  M --> DB
  M --> P["独立浏览器资料"]
  P --> C["各平台创作者后台"]
```

## 从表单到任务

1. `public/app.js` 保存当前标签页的草稿和媒体对象。切换发布形式时保留各自的临时草稿。刷新或关闭标签页会丢失尚未提交的编辑内容。
2. `src/app.js` 接收 multipart 数据。文件先写入临时位置，由 `src/validation.js` 和 `src/platforms.js` 检查账号、类型、发布时间、数量及文本限制。
3. 同次提交使用一个分组标识和一份素材。每个目标账号建立单独的任务，写入 `src/store.js` 管理的 SQLite 数据库。
4. `src/manager.js` 管理浏览器操作，按账号互斥。调度器检查本地计划时间与宽限期，任务到期才开始执行。程序重启时检查中断的任务和撤销操作。
5. 平台驱动操作实际浏览器。任务状态和日志回写数据库，前端轮询状态，更新列表、工作台和当前任务。作品统计由用户手动触发同步。

## 模块入口

| 修改方向 | 入口 |
| --- | --- |
| 路由、主题与键盘操作 | `public/app.js`、`public/preferences.js` |
| 工作台图表和布局 | `public/overview.js`、`public/workspace.css`、`public/styles.css` |
| 配置、启动及退出 | `src/config.js`、`src/server.js` |
| 接口、上传和请求检查 | `src/app.js` |
| 账号、任务、日志、统计快照 | `src/store.js` |
| 登录、发布、取消和定时 | `src/manager.js`、`src/platform-drivers.js` |
| 各平台页面操作 | `src/platform-kit.js` 以及对应平台的 `*-driver.js` |
| 作品同步与撤销 | `src/metrics-drivers.js`、`src/withdraw-drivers.js` |

## 接口边界

本机控制台使用 `GET /api/health` 和 `GET /api/state` 读取状态。账号操作位于 `/api/accounts`，发布和任务操作位于 `/api/tasks`，作品同步入口为 `POST /api/metrics/sync`。请求须来自允许的本机地址。写请求保留兼容头 `X-FlowDeck-Request: 1` 和旧版 `X-DouFlow-Request: 1`，两者任选其一。它们用于阻止跨站表单误触发，不能代替用户身份认证。

数据库保留账号与任务关联。更改清理逻辑前需考虑多个任务共享同一素材，避免过早删除。更新平台适配器时请区分平台明确返回成功、操作失败与结果未知，遇到不确定结果先让用户核实。