import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const lockFile = 'upstream.lock.json';
const upstreamPaths = [
  'src',
  '.yarn/patches',
  'scripts/internal/share-corejs-helpers.mjs',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
];
const localInputs = [
  'lite',
  'scripts',
  'package.json',
  'yarn.lock',
  '.yarnrc.yml',
  'vite.config.mjs',
  'vitest.lite.config.mts',
  'tsconfig.json',
  'tsconfig.lite.json',
  'tsconfig.lite-test.json',
  'eslint.config.mjs',
  'README.md',
  lockFile,
];

const readJson = (root, name) => JSON.parse(readFileSync(join(root, name), 'utf8'));

function writeJson(root, name, value) {
  writeFileSync(join(root, name), JSON.stringify(value, null, 2) + '\n');
}

function fingerprint(root, paths) {
  const hash = createHash('sha256');
  const walk = (name) => {
    const filename = join(root, name);
    try {
      const stat = lstatSync(filename);
      if (stat.isDirectory()) {
        hash.update('dir\0' + name + '\0');
        for (const entry of readdirSync(filename).sort()) walk(name + '/' + entry);
      } else if (stat.isFile()) {
        hash.update('file\0' + name + '\0');
        hash.update(createHash('sha256').update(readFileSync(filename)).digest());
      } else {
        throw new Error('同步路径仅接受普通文件与目录：' + name);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      hash.update('absent\0' + name + '\0');
    }
  };
  for (const path of paths) walk(path);
  return hash.digest('hex');
}

function runtimePins(pkg) {
  return {
    core: pkg.devDependencies?.['@sentry/core'] ?? pkg.dependencies?.['@sentry/core'],
    coreJs: pkg.devDependencies['core-js'],
    coreJsPure: pkg.devDependencies['core-js-pure'],
    node: pkg.engines.node,
  };
}

export function verifySnapshot(root) {
  const lock = readJson(root, lockFile);
  if (fingerprint(root, upstreamPaths) !== lock.sha256) {
    throw new Error('上游快照与锁定提交不一致。请保留本地改动并在 lite/ 中维护精简版逻辑。');
  }
  const localPackage = readJson(root, 'package.json');
  if (localPackage.version !== lock.version) {
    throw new Error('精简版版本号必须与锁定的上游版本一致。');
  }
  if (
    JSON.stringify(runtimePins(localPackage)) !== JSON.stringify(lock.runtime) ||
    localPackage.peerDependencies?.['@sentry/core'] !== lock.runtime.core
  ) {
    throw new Error('运行时依赖与上游快照不一致，请使用 sync:upstream 一起更新。');
  }
  return lock;
}

function copyPaths(from, to, paths) {
  for (const path of paths) {
    const source = join(from, path);
    const destination = join(to, path);
    if (existsSync(destination)) rmSync(destination, { recursive: true });
    if (!existsSync(source)) continue;
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(source, destination, { recursive: true });
  }
}

function run(cwd, command, args, { capture = false, env } = {}) {
  return execFileSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
  });
}

function replaceSnapshot(root, candidate, backup, paths) {
  const steps = [];
  try {
    for (const path of paths) {
      const current = join(root, path);
      const next = join(candidate, path);
      const saved = join(backup, path);
      const step = { current, saved, moved: false, installed: false };
      steps.push(step);
      mkdirSync(dirname(saved), { recursive: true });
      if (existsSync(current)) {
        renameSync(current, saved);
        step.moved = true;
      }
      if (existsSync(next)) {
        mkdirSync(dirname(current), { recursive: true });
        renameSync(next, current);
        step.installed = true;
      }
    }
  } catch (error) {
    try {
      for (const step of steps.reverse()) {
        if (step.installed) rmSync(step.current, { recursive: true });
        if (step.moved) renameSync(step.saved, step.current);
      }
    } catch (restoreError) {
      throw new AggregateError([error, restoreError], '同步和回滚均失败，原文件保存在 ' + backup, {
        cause: restoreError,
      });
    }
    throw error;
  }
}

function sync(root, ref, dryRun) {
  const lock = verifySnapshot(root);
  const before = fingerprint(root, [...localInputs, ...upstreamPaths]);
  const scratch = join(root, 'scratch');
  mkdirSync(scratch, { recursive: true });
  const mutex = join(scratch, 'upstream-sync.lock');
  mkdirSync(mutex);
  let staging;
  let preserveBackup = false;
  try {
    staging = mkdtempSync(join(scratch, 'upstream-sync-'));
    const source = join(staging, 'checkout');
    const candidate = join(staging, 'candidate');
    const backup = join(staging, 'backup');
    mkdirSync(source);
    mkdirSync(candidate);
    run(source, 'git', ['init', '--quiet']);
    run(source, 'git', ['fetch', '--depth=1', '--no-tags', '--', lock.repository, ref]);
    const commit = run(source, 'git', ['rev-parse', 'FETCH_HEAD^{commit}'], {
      capture: true,
    }).trim();
    if (commit === lock.commit) {
      console.log('当前上游快照已是 ' + commit);
      return;
    }
    run(source, 'git', ['checkout', '--detach', '--quiet', commit]);

    const sourcePackage = readJson(source, 'package.json');
    const runtime = runtimePins(sourcePackage);
    if (
      typeof sourcePackage.version !== 'string' ||
      !sourcePackage.version ||
      Object.values(runtime).some((value) => typeof value !== 'string' || !value)
    ) {
      throw new Error('上游版本或运行时依赖结构已变化，请检查快照接入方式。');
    }
    const sha256 = fingerprint(source, upstreamPaths);
    copyPaths(root, candidate, localInputs);
    copyPaths(source, candidate, upstreamPaths);
    const pkg = readJson(candidate, 'package.json');
    pkg.version = sourcePackage.version;
    pkg.devDependencies['@sentry/core'] = runtime.core;
    pkg.peerDependencies['@sentry/core'] = runtime.core;
    pkg.devDependencies['core-js'] = runtime.coreJs;
    pkg.devDependencies['core-js-pure'] = runtime.coreJsPure;
    pkg.engines.node = runtime.node;
    writeJson(candidate, 'package.json', pkg);
    writeJson(candidate, lockFile, {
      ...lock,
      commit,
      version: sourcePackage.version,
      sha256,
      runtime,
    });

    const installEnv = { ...process.env, YARN_ENABLE_SCRIPTS: 'false' };
    run(candidate, 'yarn', ['install', '--mode=skip-build'], { env: installEnv });
    for (const verification of ['lint', 'typecheck', 'test', 'build']) {
      run(candidate, 'yarn', [verification]);
    }
    if (dryRun) {
      console.log('上游候选已通过验证：' + commit);
      return;
    }
    if (fingerprint(root, [...localInputs, ...upstreamPaths]) !== before) {
      throw new Error('验证期间仓库文件发生变化，请重新运行同步。');
    }
    try {
      replaceSnapshot(root, candidate, backup, [
        ...upstreamPaths,
        'package.json',
        'yarn.lock',
        lockFile,
      ]);
    } catch (error) {
      preserveBackup = error instanceof AggregateError;
      throw error;
    }
    console.log('已切换上游快照：' + lock.commit + ' -> ' + commit);
  } finally {
    if (staging && !preserveBackup) rmSync(staging, { recursive: true, force: true });
    rmSync(mutex, { recursive: true });
  }
}

function main(args) {
  if (args.length === 1 && args[0] === '--check') {
    const lock = verifySnapshot(repo);
    console.log('上游快照检查通过：' + lock.commit);
    return;
  }
  const dryRun = args[0] === '--dry-run';
  const refs = dryRun ? args.slice(1) : args;
  if (refs.length > 1 || refs[0]?.startsWith('-')) {
    throw new Error('用法：yarn sync:upstream [--dry-run] [上游分支、标签或提交]');
  }
  sync(repo, refs[0] ?? 'master', dryRun);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
