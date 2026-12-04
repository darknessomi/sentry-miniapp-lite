import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { unpack } from '@publint/pack';
import { TraceMap } from '@jridgewell/trace-mapping';
import { packRelease } from './pack-release.mjs';
const outputFiles = [
  'sentry-miniapp-lite.d.ts',
  'sentry-miniapp-lite.js',
  'sentry-miniapp-lite.js.map',
];

const temp = await mkdtemp(join(tmpdir(), 'sentry-miniapp-lite-pack-'));
try {
  const tarballPath = await packRelease(temp);
  const { files, rootDir } = await unpack(await readFile(tarballPath));
  const contents = new Map(
    files.map(({ name, data }) => [name.slice(rootDir.length + 1), Buffer.from(data)]),
  );
  assert.deepEqual([...contents.keys()].sort(), [
    'LICENSE',
    'README.md',
    'THIRD_PARTY_NOTICES.md',
    ...outputFiles.map((name) => 'dist/' + name),
    'package.json',
  ]);
  const manifest = JSON.parse(contents.get('package.json').toString('utf8'));
  assert.equal(manifest.name, 'sentry-miniapp-lite');
  assert.equal(manifest.scripts, undefined, '发布包仅携带运行产物及公开清单');
  assert.equal(manifest.devDependencies, undefined);
  assert.equal(manifest.main, 'dist/sentry-miniapp-lite.js');
  assert.deepEqual(manifest.dependencies ?? {}, {}, '运行文件内联所有运行时依赖');
  assert.equal(manifest.peerDependencies, undefined);
  assert.deepEqual(manifest.exports, {
    '.': { types: './dist/sentry-miniapp-lite.d.ts', default: './dist/sentry-miniapp-lite.js' },
  });
  const js = contents.get(manifest.main).toString('utf8');
  const consumer = join(temp, 'consumer');
  const consumerManifest = join(consumer, 'package.json');
  await mkdir(consumer);
  await writeFile(consumerManifest, '{"name":"lite-consumer","private":true}\n');
  execFileSync(
    'npm',
    [
      'install',
      '--offline',
      '--omit=dev',
      '--no-audit',
      '--no-fund',
      '--no-package-lock',
      '--cache',
      join(temp, 'npm-cache'),
      tarballPath,
    ],
    { cwd: consumer, stdio: 'inherit' },
  );
  const installed = await readdir(join(consumer, 'node_modules'), { withFileTypes: true });
  assert.deepEqual(
    installed.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
    [manifest.name],
  );
  await writeFile(
    join(consumer, 'index.cts'),
    `import { init, setUser, withScope, type LiteOptions, type User } from 'sentry-miniapp-lite';
const user: User = { id: '42' };
const options: LiteOptions = {
  beforeSend(event) { event.user = user; return event; },
  beforeBreadcrumb(breadcrumb) { return breadcrumb; },
};
const client = init(options);
setUser(user);
setUser(null);
withScope(scope => scope.setExtra('context', 'test'));
void client?.close();

// @ts-expect-error User.id accepts only a string or number.
setUser({ id: false });
`,
  );
  await writeFile(
    join(consumer, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        module: 'Node16',
        target: 'ES2022',
        lib: ['ES2022'],
        types: [],
      },
      files: ['index.cts'],
    }),
  );
  const require = createRequire(import.meta.url);
  execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', consumer], {
    cwd: consumer,
    stdio: 'inherit',
  });
  const installedEntry = createRequire(consumerManifest).resolve(manifest.name);
  assert.equal(await readFile(installedEntry, 'utf8'), js);
  const map = new TraceMap(contents.get(manifest.main + '.map').toString('utf8'));
  assert.match(js, /sourceMappingURL=sentry-miniapp-lite\.js\.map/);
  assert.ok(map.sources.some((source) => source.endsWith('/lite/index.ts')));
  assert.ok(map.sources.some((source) => source.endsWith('/src/integrations/pagebreadcrumbs.ts')));
  assert.ok(
    !map.sources.some((source) =>
      /\/src\/(?:client\.ts|replay\/.*|integrations\/(?:networkbreadcrumbs|performance|session|minigame[^/]*|console)\.ts|transports\/(?:offlineStore|offlineRecords|consent)\.ts)$/.test(
        source,
      ),
    ),
    '可选 SDK 实现不应进入精简版运行文件',
  );
  const envelopes = [];
  const module = { exports: {} };
  let onError;
  const runtime = createContext({
    module,
    exports: module.exports,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    App: (definition) => definition,
    Page: (definition) => definition,
    wx: {
      onError(callback) {
        onError = callback;
      },
      offError(callback) {
        if (onError === callback) onError = undefined;
      },
      request(options) {
        envelopes.push(options.data);
        options.success({ statusCode: 200, header: {} });
      },
    },
  });
  runInContext(
    'URLSearchParams = undefined; TextEncoder = undefined; Promise.allSettled = undefined;',
    runtime,
  );
  runInContext(js, runtime, { filename: manifest.main });
  const sdk = module.exports;
  assert.deepEqual(Object.keys(sdk).sort(), [
    'addBreadcrumb',
    'captureException',
    'captureMessage',
    'close',
    'flush',
    'init',
    'setContext',
    'setExtra',
    'setTag',
    'setUser',
    'withScope',
  ]);
  assert.ok(sdk.init({ dsn: 'https://key@example.test/1', release: 'package-smoke' }));
  try {
    const page = runtime.Page({ onTap: () => 42 });
    assert.equal(page.onTap.call({ route: 'pages/home/index' }, { type: 'tap' }), 42);
    assert.ok(onError);
    onError('TypeError: package smoke\n    at handleTap (appservice/pages/home/index.js:12:4)');
    assert.equal(await sdk.flush(1000), true);
    assert.equal(envelopes.length, 1);
    const [, header, data] = envelopes[0].split('\n');
    assert.equal(JSON.parse(header).type, 'event');
    const event = JSON.parse(data);
    assert.equal(event.release, 'package-smoke');
    assert.equal(event.sdk.version, manifest.version);
    assert.ok(event.breadcrumbs.some(({ category }) => category === 'user.interaction'));
    assert.ok(
      event.exception.values[0].stacktrace.frames.some(
        ({ filename }) => filename === 'app:///pages/home/index.js',
      ),
    );
  } finally {
    await sdk.close(1000);
  }
  assert.equal(onError, undefined);
  console.log('精简版安装包已通过独立安装、严格类型检查和模拟微信运行验证');
} finally {
  await rm(temp, { recursive: true, force: true });
}
