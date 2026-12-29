import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test',
  testMatch: '**/*.spec.ts',
  snapshotPathTemplate: '{testDir}/visuals/{arg}{ext}',
  use: { baseURL: 'http://127.0.0.1:4179', browserName: 'chromium' },
  webServer: [
    {
      command: 'node ../../twins/github/server.js',
      url: 'http://127.0.0.1:3456/health',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 4179 --strictPort',
      url: 'http://127.0.0.1:4179',
      reuseExistingServer: !process.env.CI,
      env: {
        VITE_GH_API_BASE: 'http://127.0.0.1:3456',
        VITE_KB_OWNER: 'anokye-labs',
        VITE_KB_REPO: 'kbexplorer-template',
        VITE_KB_PATH: '',
        VITE_KB_BRANCH: 'main',
      },
    },
  ],
});
