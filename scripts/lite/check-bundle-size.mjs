import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const dist = new URL('../../dist/', import.meta.url);
assert.deepEqual(
  readdirSync(dist).sort(),
  ['sentry-miniapp-lite.d.ts', 'sentry-miniapp-lite.js', 'sentry-miniapp-lite.js.map'],
  'dist 仅允许精简版 JS、Source Map 和公开声明',
);
const file = new URL('sentry-miniapp-lite.js', dist);
const budget = 154 * 1024;
const bundle = readFileSync(file);

console.log(
  'sentry-miniapp-lite.js: ' +
    bundle.length +
    ' bytes, gzip ' +
    gzipSync(bundle).length +
    ' bytes, budget ' +
    budget +
    ' bytes',
);
if (bundle.length > budget) {
  throw new Error('精简版 JS 超出预算 ' + (bundle.length - budget) + ' 字节');
}
