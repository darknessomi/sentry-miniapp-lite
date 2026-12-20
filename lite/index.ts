import {
  Client,
  dedupeIntegration,
  eventFiltersIntegration,
  eventFromMessage,
  eventFromUnknownInput,
  functionToStringIntegration,
  getCurrentScope,
  getDefaultCurrentScope,
  initAndBind,
  linkedErrorsIntegration,
  resolvedSyncPromise,
  uuid4,
} from '@sentry/core';
import type {
  ClientOptions,
  Event,
  EventHint,
  ParameterizedString,
  Scope,
  SeverityLevel,
} from '@sentry/core';
import { version as sdkVersion } from '../package.json';
import { EnvironmentState, registerClientEnvironment } from '../src/clientState';
import { appName, isMinigame } from '../src/crossPlatform';
import { syncDebugIdsToCoreGlobal } from '../src/debugIds';
import { globalHandlersIntegration } from '../src/integrations/globalhandlers';
import { pageBreadcrumbsIntegration } from '../src/integrations/pagebreadcrumbs';
import { rewriteFramesIntegration } from '../src/integrations/rewriteframes';
import { tryCatchIntegration } from '../src/integrations/trycatch';
import {
  ClientLifetime,
  isTelemetryCritical,
  registerClientLifetime,
  withTelemetryCritical,
} from '../src/lifecycle';
import { miniappStackParser } from '../src/stacktrace';
import { createMiniappTransport, shutdownMiniappTransport } from '../src/transports/xhr';
import type { MiniappTransportOptions } from '../src/transports/xhr';
import { SDK_NAME } from '../src/version';

export {
  addBreadcrumb,
  captureException,
  captureMessage,
  close,
  flush,
  setContext,
  setExtra,
  setTag,
  setUser,
  withScope,
} from '@sentry/core';

export type { User } from '@sentry/core';

export type LiteOptions = Pick<
  ClientOptions,
  | 'dsn'
  | 'release'
  | 'environment'
  | 'sampleRate'
  | 'beforeSend'
  | 'beforeBreadcrumb'
  | 'maxBreadcrumbs'
  | 'attachStacktrace'
  | 'enabled'
  | 'tunnel'
  | 'dataCollection'
> & {
  enableSystemInfo?: boolean;
  ignoreErrors?: Array<string | RegExp>;
  transportOptions?: {
    requestTimeout?: number;
    maxConcurrentRequests?: number;
    headers?: Record<string, string>;
  };
};

type LiteClientOptions = ClientOptions<MiniappTransportOptions> & {
  enableSystemInfo?: boolean;
};

class LiteClient extends Client<LiteClientOptions> {
  private readonly lifetime: ClientLifetime;
  private readonly cleanups = new Set<() => void>();
  private closeOperation: PromiseLike<boolean> | undefined;

  public constructor(options: LiteClientOptions) {
    const lifetime = new ClientLifetime();
    const { beforeSend, beforeBreadcrumb, transportOptions } = options;
    const transport: LiteClientOptions['transport'] = (settings) =>
      createMiniappTransport(settings, () => lifetime.canSend());
    let transportFailure: { cause: unknown } | undefined;
    super({
      ...options,
      ...(beforeSend && {
        beforeSend: (event, hint) => withTelemetryCritical(() => beforeSend(event, hint)),
      }),
      beforeBreadcrumb: (breadcrumb, hint) => {
        if (!lifetime.acceptsTelemetry()) return null;
        const result = beforeBreadcrumb
          ? withTelemetryCritical(() => beforeBreadcrumb(breadcrumb, hint))
          : breadcrumb;
        return lifetime.acceptsTelemetry() ? result : null;
      },
      // Core 11.22 起会捕获工厂异常。保留其预读的 bufferSize，在工厂内展开其余配置，
      // 以便在绑定客户端之前将配置和工厂的原始异常传回调用方。
      ...(transportOptions && {
        transportOptions: Object.defineProperty({}, 'bufferSize', {
          value: transportOptions.bufferSize,
        }),
      }),
      transport: ({ url, ...defaults }) => {
        try {
          return transport({ ...defaults, ...transportOptions, url });
        } catch (cause) {
          transportFailure = { cause };
          throw cause;
        }
      },
    });
    if (transportFailure) throw transportFailure.cause;
    this.getOptions().transport = transport;
    if (transportOptions) this.getOptions().transportOptions = transportOptions;
    this.lifetime = lifetime;
    registerClientLifetime(this, lifetime);
    const sdkMetadata = this.getSdkMetadata()?.sdk;
    if (sdkMetadata) {
      sdkMetadata.settings = {
        infer_ip: this.getDataCollectionOptions().userInfo ? 'auto' : 'never',
      };
    }
    lifetime.activate();

    const environment = new EnvironmentState({
      miniappPlatform: 'wechat',
      enableSystemInfo: options.enableSystemInfo,
    });
    environment.contexts['miniapp']!['sdk_version'] = sdkVersion;
    registerClientEnvironment(this, environment);
    this.addEventProcessor((event) => environment.fillEvent(event));
    this.on('preprocessEvent', () => {
      try {
        syncDebugIdsToCoreGlobal();
      } catch (_error) {
        /* 宿主映射故障不丢弃业务错误。 */
      }
    });
  }

  public override eventFromException(exception: unknown, hint?: EventHint): PromiseLike<Event> {
    const event = eventFromUnknownInput(this, this.getOptions().stackParser, exception, hint);
    event.level = 'error';
    return resolvedSyncPromise(event);
  }

  public override eventFromMessage(
    message: ParameterizedString,
    level: SeverityLevel = 'info',
    hint?: EventHint,
  ): PromiseLike<Event> {
    return resolvedSyncPromise(
      eventFromMessage(
        this.getOptions().stackParser,
        message,
        level,
        hint,
        this.getOptions().attachStacktrace,
      ),
    );
  }

  public override captureException(exception: unknown, hint?: EventHint, scope?: Scope): string {
    if (!this.lifetime.acceptsTelemetry()) return hint?.event_id ?? uuid4();
    return super.captureException(exception, hint, scope);
  }

  public override captureMessage(
    message: ParameterizedString | string,
    level?: SeverityLevel,
    hint?: EventHint,
    scope?: Scope,
  ): string {
    if (!this.lifetime.acceptsTelemetry()) return hint?.event_id ?? uuid4();
    return super.captureMessage(message, level, hint, scope);
  }

  public override captureEvent(event: Event, hint?: EventHint, scope?: Scope): string {
    if (!this.lifetime.acceptsTelemetry()) return hint?.event_id ?? uuid4();
    return super.captureEvent(event, hint, scope);
  }

  public override registerCleanup(callback: () => void): void {
    if (this.lifetime.state === 'closed') {
      this.runCleanup(callback);
      return;
    }
    this.cleanups.add(callback);
  }

  public override close(timeout?: number): PromiseLike<boolean> {
    if (this.closeOperation) return this.closeOperation;
    if (this.lifetime.state === 'closed') return resolvedSyncPromise(false);
    const budget = this.lifetime.beginClose(timeout);
    this.closeOperation = Promise.resolve()
      .then(() => super.close(budget))
      .then(
        (result) => {
          this.dispose();
          return result;
        },
        (error) => {
          this.dispose();
          throw error;
        },
      );
    this.lifetime.finalize();
    return this.closeOperation;
  }

  public override dispose(): void {
    if (this.lifetime.state === 'closed') return;
    this.lifetime.finish();
    this.getOptions().enabled = false;
    for (const callback of this.cleanups) this.runCleanup(callback);
    this.cleanups.clear();
    const transport = this.getTransport();
    if (transport) shutdownMiniappTransport(transport);
  }

  private runCleanup(callback: () => void): void {
    try {
      callback();
    } catch (_error) {
      /* 单个监听器的清理故障不阻断其它资源释放。 */
    }
  }
}

export function init(options: LiteOptions = {}): Client | undefined {
  if (isTelemetryCritical()) return undefined;
  return withTelemetryCritical(() => {
    const scope = getDefaultCurrentScope();
    if (getCurrentScope() !== scope || appName() !== 'wechat' || isMinigame()) {
      return undefined;
    }
    const { ignoreErrors, ...configured } = options;
    const clientOptions: LiteClientOptions = {
      ...configured,
      // JS 调用者也使用精简版的固定装配。
      initialScope: {},
      debug: false,
      dataCollection: { urlQueryParams: false, ...options.dataCollection },
      _metadata: {
        sdk: {
          name: SDK_NAME,
          version: sdkVersion,
          packages: [{ name: 'npm:sentry-miniapp-lite', version: sdkVersion }],
        },
      },
      sendClientReports: false,
      stackParser: miniappStackParser,
      transport: createMiniappTransport,
      integrations: [
        functionToStringIntegration(),
        globalHandlersIntegration({ onpagenotfound: false, onmemorywarning: false }),
        tryCatchIntegration(),
        linkedErrorsIntegration(),
        dedupeIntegration(),
        rewriteFramesIntegration(),
        eventFiltersIntegration(ignoreErrors === undefined ? {} : { ignoreErrors }),
        pageBreadcrumbsIntegration(),
      ],
    };
    if (getCurrentScope() !== scope) return undefined;
    const previous = scope.getClient();
    if (previous instanceof LiteClient) {
      void Promise.resolve(previous.close(2000)).catch(() => {});
      if (scope.getClient() === previous) scope.setClient(undefined);
    }
    try {
      return initAndBind(LiteClient, clientOptions);
    } catch (error) {
      const failed = scope.getClient();
      if (failed instanceof LiteClient && failed !== previous) {
        failed.dispose();
        if (scope.getClient() === failed) scope.setClient(undefined);
      }
      throw error;
    }
  });
}
