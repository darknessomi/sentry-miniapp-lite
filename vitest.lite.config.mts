import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['lite/test/**/*.test.{ts,mjs}'],
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
    coverage: {
      provider: 'v8',
      include: ['lite/**/*.ts', 'src/**/*.ts'],
      exclude: ['lite/test/**', 'src/**/*.d.ts'],
    },
  },
});
