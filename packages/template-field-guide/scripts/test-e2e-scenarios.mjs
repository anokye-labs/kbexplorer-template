import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const playwrightCli = require.resolve('@playwright/test/cli');
const workspace = fileURLToPath(new URL('../', import.meta.url));

for (const scenario of ['slow', 'empty-repo', 'missing-repo']) {
  const result = spawnSync(process.execPath, [
    playwrightCli,
    'test',
    '--config',
    'playwright.config.ts',
    'test/e2e/scenarios.spec.ts',
    '--reporter=list',
  ], {
    cwd: workspace,
    env: { ...process.env, TWIN_SCENARIO: scenario },
    stdio: 'inherit',
  });

  if (result.error) {
    console.error(`Could not run Field Guide scenario "${scenario}":`, result.error);
    process.exitCode = 1;
    break;
  }
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    break;
  }
}
