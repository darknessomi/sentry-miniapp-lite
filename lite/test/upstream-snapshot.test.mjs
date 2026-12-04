import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { verifySnapshot } from '../../scripts/lite/sync-upstream.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));

it('接受锁定的快照，拒绝手改快照或错配的发布版本和 Core 版本', async () => {
  const lock = verifySnapshot(repo);
  expect(lock.commit).toMatch(/^[a-f0-9]{40}$/);
  const temp = await mkdtemp(join(tmpdir(), 'sentry-miniapp-lite-snapshot-'));
  try {
    for (const name of [
      'src',
      '.yarn/patches',
      'scripts/internal/share-corejs-helpers.mjs',
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
      'upstream.lock.json',
      'package.json',
    ]) {
      try {
        await cp(join(repo, name), join(temp, name), { recursive: true });
      } catch (error) {
        if (name !== '.yarn/patches' || error.code !== 'ENOENT') throw error;
      }
    }
    expect(verifySnapshot(temp)).toEqual(lock);
    const manifestPath = join(temp, 'package.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    await writeFile(manifestPath, JSON.stringify({ ...manifest, version: '0.0.0' }));
    expect(() => verifySnapshot(temp)).toThrow('精简版版本号必须与锁定的上游版本一致');
    await writeFile(
      manifestPath,
      JSON.stringify({
        ...manifest,
        devDependencies: { ...manifest.devDependencies, '@sentry/core': '0.0.0' },
      }),
    );
    expect(() => verifySnapshot(temp)).toThrow('运行时依赖与上游快照不一致');
    await writeFile(join(temp, 'src/local.js'), '// Local edit');
    expect(() => verifySnapshot(temp)).toThrow('上游快照与锁定提交不一致');
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
