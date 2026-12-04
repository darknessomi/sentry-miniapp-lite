import { copyFile, mkdir } from 'node:fs/promises';

const output = new URL('../../examples/wxapp-lite/lib/', import.meta.url);
await mkdir(output, { recursive: true });
for (const name of ['sentry-miniapp-lite.js', 'sentry-miniapp-lite.js.map']) {
  await copyFile(new URL('../../dist/' + name, import.meta.url), new URL(name, output));
}
