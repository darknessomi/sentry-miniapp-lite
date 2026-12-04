import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { transformAsync } from '@babel/core';
import transformRegenerator from '@babel/plugin-transform-regenerator';
import { defineConfig } from 'vite';
import { shareCorejsHelpers } from './scripts/internal/share-corejs-helpers.mjs';

const require = createRequire(import.meta.url);
const manifest = require('./package.json');
const core = require('@sentry/core/package.json');
if (core.version !== manifest.devDependencies['@sentry/core']) {
  throw new Error('Core 安装版本与锁定版本不一致，请运行 yarn install --immutable');
}

const notices = ['./LICENSE', './THIRD_PARTY_NOTICES.md']
  .map((name) => readFileSync(new URL(name, import.meta.url), 'utf8'))
  .join('\n');

export default defineConfig({
  define: { __SENTRY_DEBUG__: false },
  build: {
    target: 'es2015',
    emptyOutDir: true,
    minify: 'oxc',
    sourcemap: true,
    lib: {
      entry: resolve(import.meta.dirname, 'lite/entry.ts'),
      formats: ['cjs'],
      fileName: () => 'sentry-miniapp-lite.js',
    },
    rolldownOptions: {
      external: [],
      output: { exports: 'named' },
    },
  },
  plugins: [
    shareCorejsHelpers(),
    {
      name: 'sentry-miniapp-lite-compat',
      enforce: 'post',
      renderChunk: {
        order: 'post',
        async handler(code, chunk) {
          const result = await transformAsync(code, {
            filename: chunk.fileName,
            babelrc: false,
            configFile: false,
            comments: true,
            compact: true,
            sourceMaps: true,
            sourceType: 'unambiguous',
            plugins: [transformRegenerator],
          });
          return result?.code ? { code: result.code, map: result.map ?? null } : null;
        },
      },
      generateBundle(_options, bundle) {
        for (const output of Object.values(bundle)) {
          if (output.type === 'chunk') output.code += '\n/*!\n' + notices + '\n*/\n';
        }
      },
    },
  ],
});
