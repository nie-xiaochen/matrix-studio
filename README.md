<p align="center"><img src="public/favicon.svg" width="64" height="64" alt=""></p>

<h1 align="center">矩阵工坊 · Matrix Studio</h1>

<p align="center">在自己的电脑上管理多个创作者账号，从准备素材到查看作品数据。</p>

<p align="center">
  <a href="LICENSE">MIT</a> · Node.js ≥ 22.13 · SQLite · Playwright
</p>
<p align="center">
  <a href="#快速开始">快速开始</a> · <a href="docs/guide.md">使用指南</a> · <a href="docs/architecture.md">架构</a> · <a href="CONTRIBUTING.md">参与贡献</a> · <a href="README.en.md">English</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dark.png">
  <img src="docs/screenshots/dashboard.png" alt="矩阵工坊工作台，展示发布趋势、平台分布与最近任务。截图使用模拟数据。" width="100%">
</picture>

矩阵工坊把同一份素材分发给多个账号，每个账号都有独立的发布进度和日志。你可以先预览文案，安排电脑在指定时间开始上传，再到「作品数据」按平台查看反馈。浏览器会话、数据库和素材保存在本机，使用项目无需部署云服务。

> [!IMPORTANT]
> 当前为早期版本。工具会操作真实的创作者后台，**网页默认选择自动发布**。第一次使用建议切换到「确认后发布」，核对目标账号和内容。仅使用你有权管理的账号和素材，遵守各平台规则。平台页面或权限变化可能影响自动化。

## 快速开始

准备 [Node.js](https://nodejs.org/) 22.13 或以上版本和 Microsoft Edge。下载仓库 ZIP 并解压，或克隆仓库，在包含 `package.json` 的目录执行以下命令。

```sh
npm ci
npm start
```

打开 **[http://127.0.0.1:3210](http://127.0.0.1:3210)**。保持终端运行，结束时按 Ctrl+C。没有 Edge 时，请参考[浏览器与端口配置](docs/guide.md#浏览器与端口)。前端无需构建，首次启动自动创建 SQLite 数据库。

1. 在「账号管理」添加账号，用平台官方页面完成登录。
2. 在「新建发布」选择账号和内容类型，放入素材，填写标题、正文和话题。
3. 点「预览发布效果」核对内容。只想体验界面时停在这里即可。
4. 提交后在「任务记录」查看各账号的进度。遇到验证提示，请在浏览器内自行完成。

## 平台与内容

下表列出代码已适配的发布形式及本地校验上限。实际能力还取决于平台页面、地区和账号权限。本次开源整理未进行真实账号发布验证。

| 创作者后台 | 发布形式 | 标题上限 | 话题上限 |
| --- | --- | ---: | ---: |
| 抖音 | 视频 | 30 字 | 10 |
| 小红书 | 视频、图文笔记（1–18 张图） | 20 字 | 10 |
| 快手 | 视频 | 30 字 | 3 |
| 微信视频号 | 视频 | 30 字 | 10 |
| 微信公众号 | 纯文本文章和 1 张封面 | 64 字 | — |

- **多账号分发**。一次提交最多 20 个账号，同时选择多个平台时采用最严格的内容限制。同一账号的浏览器操作依次处理。
- **本地定时**。选择的是开始执行的时间。电脑和服务需保持运行，错过宽限期的任务会失败。
- **作品数据**。手动同步平台提供的播放、点赞、评论、收藏或分享等指标。不同平台返回的字段可能不同。
- **工作台**。切换 7 天或 30 天趋势，使用浅色或深色主题。按 Ctrl/⌘ + K 搜索账号和任务。

| 新建发布 | 作品数据 |
| --- | --- |
| ![发布选项与素材上传](docs/screenshots/publish-multi-platform.png) | ![作品数据与平台筛选](docs/screenshots/post-metrics.png) |

[账号管理](docs/screenshots/accounts-multi-platform.png) · [发布预览](docs/screenshots/publish-preview.png) · [窄屏布局](docs/screenshots/dashboard-mobile.png) · [更多演示截图](docs/screenshots/)

## 数据和操作安全

- 服务仅监听本机回环地址，没有内置用户鉴权。不要通过代理或隧道对外开放。
- `data/` 可能含有效登录凭据和私人素材。请勿上传、提交或附在 Issue 中。参见[安全说明](SECURITY.md)。
- **撤销作品可能删除平台上的真实内容**。若同一账号有重名作品，请在平台后台手动核对。结果不明确时先检查平台，再决定是否重试。

## 开发

```sh
npm test
npm run test:ui
npm run check:repo
```

单元和接口测试使用临时数据。界面测试需要 Edge，使用模拟账号和任务，不会登录平台或发布作品。仓库检查会读取 Git 跟踪文件，请在 Git 工作副本中运行。开发时可以使用 `npm run dev`。

[使用与故障排查](docs/guide.md) · [模块与数据流](docs/architecture.md) · [贡献指南](CONTRIBUTING.md) · [版本记录](CHANGELOG.md)

## 致谢与许可

项目灵感来自 [social-auto-upload](https://github.com/dreammis/social-auto-upload)，界面设计参考 [Ant Design Pro](https://github.com/ant-design/ant-design-pro) 和 [Vue Vben Admin](https://github.com/vbenjs/vue-vben-admin)。项目独立开发，与各内容平台无官方隶属关系。

本项目采用 [MIT License](LICENSE)。依赖及其各自的许可证见[第三方说明](THIRD_PARTY.md)。