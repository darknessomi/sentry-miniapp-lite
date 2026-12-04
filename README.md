# Sentry Miniapp Lite

**Sentry Miniapp Lite 面向主包空间紧张、需要排查线上异常的原生微信小程序。** 它把 JavaScript 异常发到 Sentry，让开发者结合设备信息、报错前的页面、导航和交互记录，以及 Source Map 还原出的业务堆栈，定位难以复现的问题。

项目优先控制接入监控增加的运行时代码。`2.3.1` 的独立 JS 实测为 **150.22 KiB**，构建会检查 **154 KiB** 的 JS 预算。接入小程序时，复制一份 CommonJS 文件即可运行。

简体中文 · [English](docs/README.en.md)

## 上游项目与文档

查询完整 SDK 的接入指南、API 配置、跨端支持、示例或发布记录时，请到原项目查看。[原项目仓库](https://github.com/lizhiyao/sentry-miniapp) · [原项目文档](https://sentry-miniapp.pages.dev/)

本项目保留的错误采集、Source Map 和面包屑复用所锁定的原项目源码，**精简版版本号跟随该上游快照的版本号**。当前 `sentry-miniapp-lite@2.3.1` 对齐 `sentry-miniapp@2.3.1`。查阅原项目文档时，可按同一版本核对这部分功能。具体源码提交见 [上游版本锁](upstream.lock.json)。

## 接入

在业务项目中，用 npm 安装 GitHub Release 的精简版归档，再在微信开发者工具中执行「构建 npm」。[GitHub Releases](https://github.com/darknessomi/sentry-miniapp-lite/releases)

```sh
npm install https://github.com/darknessomi/sentry-miniapp-lite/releases/download/v2.3.1/sentry-miniapp-lite-2.3.1.tgz
```

npm 12 默认限制远程归档依赖。用 `--allow-remote=root` 允许当前项目直接安装该归档。[npm 12 发布说明](https://github.com/npm/cli/releases/tag/v12.0.0)

```sh
npm install --allow-remote=root https://github.com/darknessomi/sentry-miniapp-lite/releases/download/v2.3.1/sentry-miniapp-lite-2.3.1.tgz
```

也可从同一 Release 下载独立的 `sentry-miniapp-lite.js` 放入 `lib/`，并将示例中的 `require` 改为 `require('./lib/sentry-miniapp-lite.js')`。单文件已内置运行时依赖。

在小程序后台把 DSN 对应的上报域名配置为合法请求域名，在 `App()` 注册前初始化。

```js
const Sentry = require('sentry-miniapp-lite');

Sentry.init({
  dsn: 'YOUR_DSN',
  release: 'my-miniapp@1.0.0',
  environment: 'production',
});

App({});
```

TypeScript 项目只需安装精简包，即可从 `sentry-miniapp-lite` 导入 `LiteOptions` 和 `User`。

## 采集范围

- 自动记录宿主全局异常、未处理的 Promise 拒绝和计时器回调异常。业务也可以调用 `captureException` 或 `captureMessage`。
- 错误事件可携带页面生命周期、路由跳转、点击或触摸的面包屑。可通过 `beforeBreadcrumb` 和 `beforeSend` 调整采集，默认省略页面与路由的查询参数。
- 支持 `setUser`、`setTag`、`setContext`、`setExtra` 和 `withScope`，用于补充业务上下文。
- 事件通过微信请求通道实时发送，受内存队列、请求超时和 Sentry 限流约束。

构建裁去 Core 内部调试日志。性能追踪、用户反馈、会话、独立日志与指标、离线补发和回放由上游完整 SDK 提供。

`dist/` 生成一份 CommonJS 运行文件及其 Source Map、公开类型。部署前把 Source Map 与匹配的 JS 上传到 Sentry，并使用实际构建的 `release` 或 Debug ID。小程序发布包只需运行 JS。

## 维护

`src/` 保存锁定的上游快照，`lite/` 维护精简入口和测试。运行 `yarn sync:upstream --dry-run` 可先验证候选版本，运行 `yarn sync:upstream` 则在类型、行为和构建检查通过后替换快照。支持传入分支、标签或提交。[维护命令](DEVELOPMENT.md)

[微信示例](examples/wxapp-lite/README.md)
