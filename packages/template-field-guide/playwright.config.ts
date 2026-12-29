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
      command: 'vite preview --config vite.config.ts --host 127.0.0.1 --port 4179 --strictPort',
      url: 'http://127.0.0.1:4179',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
