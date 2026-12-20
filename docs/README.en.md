# Sentry Miniapp Lite

**Sentry Miniapp Lite is for native WeChat Mini Programs with a tight main-package budget that still need to diagnose production errors.** It sends JavaScript errors to Sentry with device context and recent page, navigation and interaction breadcrumbs. Source Maps help locate the original application code.

The priority is to keep the runtime small. The standalone JS in `2.3.2` measures **148.53 KiB**, and the build enforces a **154 KiB** JS budget. The mini program runs from one CommonJS file.

[简体中文](../README.md)

## Upstream project and documentation

Go to the upstream project for the full SDK's integration guides, configuration reference, platform support, examples and release history. [Upstream repository](https://github.com/lizhiyao/sentry-miniapp) · [Upstream documentation](https://sentry-miniapp.pages.dev/)

The Lite edition reuses the pinned upstream source for error collection, Source Maps and breadcrumbs. **Its version number follows the upstream snapshot**. `sentry-miniapp-lite@2.3.2` corresponds to `sentry-miniapp@2.3.2`, so you can consult upstream docs for that version for the retained features. [Pinned upstream source](../upstream.lock.json)

## Install

Install from npm and run **Build npm** in the WeChat developer tools. [npm package](https://www.npmjs.com/package/sentry-miniapp-lite)

```sh
npm install sentry-miniapp-lite
```

GitHub Releases also provides the same `.tgz` archive and the standalone `sentry-miniapp-lite.js`. To use the standalone file, copy it into `lib/` and use `require('./lib/sentry-miniapp-lite.js')`. [GitHub Releases](https://github.com/darknessomi/sentry-miniapp-lite/releases)

Add your Sentry ingest domain to the project's request allowlist and initialize the SDK before calling `App()`.

```js
const Sentry = require('sentry-miniapp-lite');

Sentry.init({
  dsn: 'YOUR_DSN',
  release: 'my-miniapp@1.0.0',
});

App({});
```

Use `captureException`, `captureMessage` or `addBreadcrumb` for explicit reporting and context. Page and navigation query parameters are omitted by default. The build also includes a Source Map and public TypeScript declarations. TypeScript users can import `LiteOptions` and `User` directly from `sentry-miniapp-lite`. All required types ship with the package.

When Sentry applies both global and error-specific rate limits, the SDK uses the later deadline.

The Lite build trims Core's internal debug logging. Tracing, user feedback, sessions, standalone logs and metrics, offline delivery and replay are available in the full SDK.

The upstream snapshot lives in `src/`. The Lite entry and tests live in `lite/`. Run `yarn sync:upstream --dry-run` to check an update and `yarn sync:upstream` to apply a validated snapshot. See the [maintenance guide](../DEVELOPMENT.md) and the [WeChat example](../examples/wxapp-lite/README.md).
