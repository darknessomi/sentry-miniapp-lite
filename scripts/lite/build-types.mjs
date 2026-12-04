import { rollup } from 'rollup';
import { dts } from 'rollup-plugin-dts';

const bundle = await rollup({
  input: 'lite/index.ts',
  plugins: [dts({ tsconfig: 'tsconfig.lite.json', respectExternal: true })],
});
try {
  await bundle.write({ file: 'dist/sentry-miniapp-lite.d.ts', format: 'es' });
} finally {
  await bundle.close();
}
