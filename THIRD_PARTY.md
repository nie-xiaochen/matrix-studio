# 第三方说明

仓库分发应用源码与使用模拟数据生成的截图。浏览器和 npm 依赖由使用者另行安装。MIT 许可适用于本项目代码，各依赖继续使用自己的许可证。

| 直接依赖 | 用途 | 许可证 |
| --- | --- | --- |
| [Express](https://github.com/expressjs/express) | 本地 HTTP 服务和静态资源 | MIT |
| [Busboy](https://github.com/mscdex/busboy) | 流式读取 multipart 表单 | MIT |
| [Playwright Core](https://github.com/microsoft/playwright) | 控制浏览器 | Apache-2.0 |

依赖的确切版本与完整性信息见 [package-lock.json](package-lock.json)。安装后可在相应包目录中查看 LICENSE 和适用的 NOTICE。重新分发包含依赖或浏览器的二进制版本时，请先核对相应许可与归属声明。

项目功能设计受到 [social-auto-upload](https://github.com/dreammis/social-auto-upload) 启发，工作台布局参考了 [Ant Design Pro](https://github.com/ant-design/ant-design-pro) 和 [Vue Vben Admin](https://github.com/vbenjs/vue-vben-admin)。平台与产品名称用于说明兼容性，不代表官方认可或合作。