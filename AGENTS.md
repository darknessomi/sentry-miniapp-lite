# AGENTS.md

本仓库交付原生微信小程序精简 SDK。保留错误收集、Source Map 和页面、导航、交互面包屑。主要入口见 [README](README.md)。

## 修改与同步

- 精简实现和测试放在 `lite/`，构建及同步脚本放在 `scripts/lite/`。
- `src/` 是上游快照。需要更新时按 [上游同步](DEVELOPMENT.md#更新上游快照)执行 `yarn sync:upstream`，本地行为改在 `lite/`。保持上游源码、Core、CoreJS、补丁和许可版本一致。
- 复用上游模块和 Core 的错误处理。修改宿主调用时，检查缺少可选 API、业务回调保持原有行为、关闭和重初始化。
- 默认构建只生成精简版 CommonJS、Source Map 和公开声明。由构建检查核对输出目录和实际归档。

## 验证与协作

- 改源码或同步后运行 `yarn lint`、`yarn typecheck`、`yarn test` 和 `yarn build`。改微信示例时运行 `yarn build:miniapp`。
- 新增测试优先覆盖真实错误 envelope、宿主回调或最终产物的行为。修改用户可见行为时同步中英文 README 及相关示例。
- 涉及分支、提交、PR 或发版时先读 [CONTRIBUTING.md](CONTRIBUTING.md)。遵循 GitHub Flow，`master` 为唯一长期分支。提交使用中文 Conventional Commits。
- 遇到上游 Core 升级时，通过快照同步更新依赖。有关联 Issue 的 PR 合并且 CI 通过后，确认目标版本和 Issue 的收尾状态。
