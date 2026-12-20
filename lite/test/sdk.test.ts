import { getCurrentScope, getIsolationScope, type Event } from '@sentry/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetPlatformCache } from '../../src/crossPlatform';
import { captureException, captureMessage, close, flush, init, withScope } from '../entry';

type HostCallback = (value: unknown) => void;
type Page = {
  onLoad?: (this: { route: string }, query: Record<string, string>) => void;
  onTap: (this: { route: string }, event: { type: string }) => string;
};

const dsn = 'https://key@example.test/42';
const errorHandlers = new Set<HostCallback>();
const rejectionHandlers = new Set<HostCallback>();
const requests: Array<{ url: string; data: string }> = [];
const registerPageNotFound = vi.fn();
const registerMemoryWarning = vi.fn();
const app = <T>(definition: T): T => definition;
const page = <T>(definition: T): T => definition;
const navigate = vi.fn((_options: { url: string }) => 'native navigation');

function host(responseHeaders: Record<string, string> = {}) {
  return {
    request(request: {
      url: string;
      data: string;
      success: (response: { statusCode: number; header: object }) => void;
    }) {
      requests.push(request);
      request.success({ statusCode: 200, header: responseHeaders });
      return { abort() {} };
    },
    onError(handler: HostCallback) {
      errorHandlers.add(handler);
    },
    offError(handler: HostCallback) {
      errorHandlers.delete(handler);
    },
    onUnhandledRejection(handler: HostCallback) {
      rejectionHandlers.add(handler);
    },
    offUnhandledRejection(handler: HostCallback) {
      rejectionHandlers.delete(handler);
    },
    onPageNotFound: registerPageNotFound,
    onMemoryWarning: registerMemoryWarning,
    navigateTo: navigate,
    getDeviceInfo: () => ({ model: 'WeChat fixture', system: 'iOS 18' }),
  };
}

function events(): Event[] {
  return requests.map((request) => {
    const [, item, body] = request.data.split('\n');
    expect(JSON.parse(item).type).toBe('event');
    return JSON.parse(body) as Event;
  });
}

beforeEach(() => {
  requests.length = 0;
  errorHandlers.clear();
  rejectionHandlers.clear();
  registerPageNotFound.mockClear();
  registerMemoryWarning.mockClear();
  navigate.mockClear();
  resetPlatformCache();
  getCurrentScope().clearBreadcrumbs();
  getIsolationScope().clearBreadcrumbs();
  vi.stubGlobal('App', app);
  vi.stubGlobal('Page', page);
  vi.stubGlobal('getCurrentPages', () => [{ route: 'pages/home/index' }]);
  vi.stubGlobal('wx', host());
});

afterEach(async () => {
  if (getCurrentScope().getClient()) await close(1000);
  getCurrentScope().setClient(undefined);
  vi.unstubAllGlobals();
  resetPlatformCache();
});

describe('原生微信精简入口', () => {
  it.each(['missing', 'other-miniapp', 'wechat-game'])('跳过不适用的宿主 %s', (runtime) => {
    if (runtime === 'wechat-game') {
      vi.stubGlobal('GameGlobal', {});
    } else {
      vi.stubGlobal('wx', undefined);
      if (runtime === 'other-miniapp') vi.stubGlobal('my', host());
    }
    expect(init({ dsn })).toBeUndefined();
    expect(errorHandlers.size).toBe(0);
  });

  it('真实上报全局、Promise 和手动异常，携带脱敏的页面、交互和路由记录', async () => {
    const client = init({ dsn, release: 'lite@fixture', dataCollection: { userInfo: false } });
    expect(client).toBeDefined();
    expect(registerPageNotFound).not.toHaveBeenCalled();
    expect(registerMemoryWarning).not.toHaveBeenCalled();

    const Page = globalThis as unknown as { Page(definition: Page): Page };
    const App = globalThis as unknown as { App: typeof app };
    App.App({ onLaunch() {} }).onLaunch();
    const definition = Page.Page({ onTap: () => 'original handler' });
    const receiver = { route: 'pages/home/index' };
    definition.onLoad?.call(receiver, { token: 'page-query-canary' });
    expect(definition.onTap.call(receiver, { type: 'tap' })).toBe('original handler');
    const wx = globalThis as unknown as { wx: { navigateTo: typeof navigate } };
    expect(wx.wx.navigateTo({ url: '/pages/details/index?token=navigation-query-canary' })).toBe(
      'native navigation',
    );

    for (const handler of errorHandlers) {
      handler('TypeError: native failure\n    at tap (appservice/pages/home/index.js:12:4)');
    }
    for (const handler of rejectionHandlers) handler({ reason: 'rejected without Error' });
    captureException(new Error('manual failure'));
    captureMessage('manual message');
    expect(await flush(1000)).toBe(true);
    expect(requests).toHaveLength(4);
    expect(
      requests.every(({ url }) => url.startsWith('https://example.test/api/42/envelope/')),
    ).toBe(true);
    const captured = events();
    expect(captured.map((event) => event.release)).toEqual(Array(4).fill('lite@fixture'));
    const native = captured.find(
      (event) => event.exception?.values?.[0]?.value === 'native failure',
    );
    expect(native?.exception?.values?.[0]?.stacktrace?.frames?.[0]?.filename).toBe(
      'app:///pages/home/index.js',
    );
    expect(native?.contexts?.['miniapp']?.['platform']).toBe('wechat');
    expect(native?.breadcrumbs?.map((breadcrumb) => breadcrumb.category)).toEqual(
      expect.arrayContaining(['page.lifecycle', 'user.interaction', 'navigation']),
    );
    expect(JSON.stringify(native?.breadcrumbs)).not.toMatch(/-query-canary/);
    expect(
      captured.some((event) => event.exception?.values?.[0]?.type === 'UnhandledRejection'),
    ).toBe(true);
  });

  it('上报配置读取失败时抛出原异常，不绑定失效客户端，允许重新初始化', async () => {
    const failure = new Error('headers unavailable');
    const transportOptions = {
      get headers(): Record<string, string> {
        throw failure;
      },
    };
    expect(() => init({ dsn, transportOptions })).toThrow(failure);
    expect(getCurrentScope().getClient()).toBeUndefined();
    expect(errorHandlers.size).toBe(0);
    expect(rejectionHandlers.size).toBe(0);

    init({ dsn, transportOptions: { requestTimeout: 1500, headers: { 'X-Test': 'retry' } } });
    captureMessage('recovered');
    expect(await flush(1000)).toBe(true);
    expect(requests[0]).toMatchObject({ timeout: 1500, header: { 'X-Test': 'retry' } });
    expect(events().map((event) => event.message)).toEqual(['recovered']);
  });

  it('错误类别限流结束后仍遵守更长的全局限流期限', async () => {
    vi.stubGlobal('wx', host({ 'X-Sentry-Rate-Limits': '0:error:organization,60::organization' }));
    init({ dsn });
    captureMessage('first');
    expect(await flush(1000)).toBe(true);
    captureMessage('rate limited');
    expect(await flush(1000)).toBe(true);
    expect(events().map((event) => event.message)).toEqual(['first']);
  });

  it('拒绝临时作用域和采集回调内的重入，并保留业务过滤器', async () => {
    const recursiveInits: unknown[] = [];
    const owner = init({
      dsn,
      beforeSend(event) {
        recursiveInits.push(init({ dsn }));
        return event.message === 'drop' ? null : event;
      },
    });

    withScope(() => expect(init({ dsn })).toBeUndefined());
    captureMessage('drop');
    captureMessage('keep');
    await flush(1000);
    expect(recursiveInits).toEqual([undefined, undefined]);
    expect(getCurrentScope().getClient()).toBe(owner);
    expect(events().map((event) => event.message)).toEqual(['keep']);
  });

  it('替换时及时移除旧监听，关闭时拒绝新事件并排空已捕获事件', async () => {
    const first = init({ dsn, release: 'first' });
    const oldErrorHandler = [...errorHandlers][0];
    const replacement = init({ dsn, release: 'second' });
    expect(replacement).toBeDefined();
    expect(replacement).not.toBe(first);
    expect(errorHandlers.size).toBe(1);
    oldErrorHandler('TypeError: stale');

    captureMessage('before close');
    const pending = replacement?.close(1000);
    expect(replacement?.close(1000)).toBe(pending);
    captureMessage('during close');
    expect(await pending).toBe(true);
    expect(errorHandlers.size).toBe(0);
    expect(rejectionHandlers.size).toBe(0);
    expect(events().map(({ release, message }) => [release, message])).toEqual([
      ['second', 'before close'],
    ]);
  });
});
