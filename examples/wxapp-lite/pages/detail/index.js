const Sentry = require('../../lib/sentry-miniapp-lite.js');

Page({
  captureError() {
    Sentry.captureException(new Error('Sentry Miniapp Lite test error'));
  },

  throwError() {
    throw new Error('Sentry Miniapp Lite unhandled test error');
  },
});
