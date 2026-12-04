import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pack } from '@publint/pack';
import { verifySnapshot } from './sync-upstream.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const publishedFields = [
  'name',
  'version',
  'description',
  'repository',
  'homepage',
  'author',
  'license',
  'keywords',
  'type',
  'sideEffects',
  'engines',
  'main',
  'types',
  'exports',
  'files',
  'peerDependencies',
  'peerDependenciesMeta',
];

export async function packRelease(destination) {
  verifySnapshot(repo);
  const source = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'));
  const manifest = Object.fromEntries(
    publishedFields.filter((key) => Object.hasOwn(source, key)).map((key) => [key, source[key]]),
  );
  const staging = await mkdtemp(join(tmpdir(), 'sentry-miniapp-lite-release-'));
  try {
    for (const file of ['README.md', 'LICENSE', ...manifest.files]) {
      const target = join(staging, file);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(join(repo, file), target);
    }
    await writeFile(join(staging, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
    await mkdir(destination, { recursive: true });
    return await pack(staging, { packageManager: 'npm', ignoreScripts: true, destination });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(await packRelease(resolve(process.argv[2] ?? 'scratch')));
}
