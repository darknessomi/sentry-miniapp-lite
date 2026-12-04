const Sentry = require('./lib/sentry-miniapp-lite.js');

Sentry.init({
  dsn: 'YOUR_DSN',
  release: 'sentry-miniapp-lite-demo',
  environment: 'example',
});

App({});
