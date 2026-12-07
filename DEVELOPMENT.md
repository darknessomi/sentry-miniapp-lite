# 维护 Sentry Miniapp Lite

开发环境使用 Node.js 20.19+、22.13+ 或 24+，以及 `package.json` 固定的 Yarn。下列命令面向本仓库的原生微信精简版。

```sh
corepack enable
yarn install --immutable
yarn lint
yarn typecheck
yarn test
yarn build
```

## 精简产物

`yarn build` 清理并重建 `dist/`，生成 `sentry-miniapp-lite.js`、`sentry-miniapp-lite.js.map` 和 `sentry-miniapp-lite.d.ts`。检查涵盖 JS 体积预算、离开仓库后的微信模拟宿主、归档实际内容及运行时导出。需要在开发者工具中核对时，运行 `yarn build:miniapp` 并打开 `examples/wxapp-lite`。

[架构文档](ARCHITECTURE.md)、`website/`、`test/` 和其它示例记录的是上游完整 SDK。精简版的使用方式以 [README](README.md) 和本文件为准。

## 更新上游快照

GitHub Actions 每周一北京时间 09:03 检查上游最新的正式 Release，也可手动运行 `Check Upstream Release`。发布版本高于 `upstream.lock.json` 中的版本时，会在本仓库创建 Issue。同一版本只提醒一次。

使用分支、标签或完整提交 SHA。省略引用时读取上游的 `master`。

```sh
yarn sync:upstream --dry-run
yarn sync:upstream master
```

脚本按 [upstream.lock.json](upstream.lock.json) 记录的远端和提交维护以下输入。

- `src/`、上游的 CoreJS 构建辅助和 Yarn 补丁。
- 原始许可及第三方声明。
- `@sentry/core`、两种 CoreJS 模式、Node 依赖范围和相应的 Yarn 锁文件。

同步先校验当前快照，再在临时目录取出上游提交、对齐包版本、生成候选依赖锁并运行 lint、类型检查、测试和完整构建。通过后替换快照文件。精简实现维护在 `lite/`，同步期间检测到快照或本地验证输入被编辑时会停止。应用后运行 `yarn install --immutable` 对齐本地依赖，再按仓库流程审查变更并提交。

如果候选上游改变了接口、依赖结构或体积预算，命令会报告具体失败。结合候选版本调整 `lite/` 的适配或构建配置，再重新验证并同步。

`yarn check:upstream` 可离线核对快照内容及运行时依赖。普通构建使用仓库中已锁定的文件。

## GitHub 和 npm 发版

PR 合入 `master` 且 CI 通过后，从对应提交推送 `v<上游版本>` 标签。`Publish Lite` 校验标签、包版本和上游快照版本一致，构建并检查安装包，再将精简版归档、独立 JS、Source Map 和公开声明上传到 GitHub Release。

GitHub Release 发布后，npm 作业下载同一个 `.tgz`，核对构建时记录的 SHA-256，再用 Trusted Publishing 公开发布到 npm 的 `latest`。GitHub Release 成功而 npm 作业失败时，在该次 GitHub Actions 运行中选择 **Re-run failed jobs**。npm 可能需要几分钟处理新版本，处理完成后用 `npm view sentry-miniapp-lite@<版本> dist.integrity` 核对。

在 npm 包的 **Settings → Trusted Publisher** 添加以下配置。新连接需要在创建后两天内完成第一次成功发布，配置时间应与下一次正式打标签协调。[npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)

| 字段 | 值 |
| --- | --- |
| Publisher | GitHub Actions |
| Label | `Publish Lite`（可选） |
| Organization or user | `darknessomi` |
| Repository | `sentry-miniapp-lite` |
| Workflow filename | `publish.yml` |
| Environment name | 留空 |
| Allowed actions | 启用 **Allow npm publish** |

开发依赖安装后由 `prepare` 初始化 Husky。构建后运行 `yarn pack:release`，可在 `scratch/` 生成使用独立公开清单的 npm 归档。该清单只携带供安装和运行使用的字段。

修复 GitHub Release 的 `.tgz` 时，可在 `master` 上手动运行 `Publish Lite` 并填写现有发布标签。工作流核对三个独立产物的校验和，并且仅在替换归档的 SHA-512 与 npm 已发布版本一致时更新 GitHub Release。
