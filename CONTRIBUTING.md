# Contributing to Sentry Miniapp Lite

Read [DEVELOPMENT.md](DEVELOPMENT.md) for the build, package verification and upstream snapshot workflow.

## Changes

- Branch from the latest `master` and use a pull request to merge back to `master`.
- Keep the Lite entry and tests in `lite/`. Update the upstream snapshot through `yarn sync:upstream`.
- Run `yarn lint`, `yarn typecheck`, `yarn test` and `yarn build`. When changing the native WeChat example, also run `yarn build:miniapp`.
- Test runtime behavior through the supported Lite entry or the actual packaged bundle. Preserve application callback arguments, results and exceptions when adding host instrumentation.
- Update the documentation for user-visible changes. Use Conventional Commits with a Chinese subject, for example `fix(sdk): 保留页面回调的返回值`.

This project is licensed under the [MIT License](LICENSE).
