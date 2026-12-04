import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'sentry-miniapp-lite-types-'));
try {
  execFileSync(
    process.execPath,
    [
      join(repo, 'node_modules/typescript/bin/tsc'),
      '--project',
      'tsconfig.lite.json',
      '--emitDeclarationOnly',
      '--outDir',
      temp,
    ],
    { cwd: repo, stdio: 'inherit' },
  );
  copyFileSync(join(temp, 'lite/index.d.ts'), join(repo, 'dist/sentry-miniapp-lite.d.ts'));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
