import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4175',
    headless: true,
  },
  projects: [
    { name: 'desktop-chromium', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    { name: 'tablet-chromium', use: { browserName: 'chromium', viewport: { width: 768, height: 1024 } } },
    { name: 'mobile-chromium', use: { browserName: 'chromium', viewport: { width: 390, height: 844 } } },
    { name: 'desktop-firefox', use: { browserName: 'firefox', viewport: { width: 1440, height: 900 } } },
    { name: 'tablet-firefox', use: { browserName: 'firefox', viewport: { width: 768, height: 1024 } } },
    { name: 'mobile-firefox', use: { browserName: 'firefox', viewport: { width: 390, height: 844 } } },
    { name: 'desktop-webkit', use: { browserName: 'webkit', viewport: { width: 1440, height: 900 } } },
    { name: 'tablet-webkit', use: { browserName: 'webkit', viewport: { width: 768, height: 1024 } } },
    { name: 'mobile-webkit', use: { browserName: 'webkit', viewport: { width: 390, height: 844 } } },
  ],
  webServer: [
    {
      command: 'node ../../twins/github/server.js',
      url: 'http://127.0.0.1:3457/health',
      env: { TWIN_PORT: '3457' },
      reuseExistingServer: false,
      timeout: 10000,
    },
    {
      // The local loader imports the generated manifest statically, so a clean checkout needs one first.
      command: 'npm run prebuild && npm run dev -- --host 127.0.0.1 --port 4175 --strictPort',
      url: 'http://127.0.0.1:4175',
      env: {
        VITE_GH_API_BASE: 'http://127.0.0.1:3457',
        VITE_KB_OWNER: 'anokye-labs',
        VITE_KB_REPO: 'kbexplorer-template',
        VITE_KB_BRANCH: 'main',
      },
      reuseExistingServer: false,
      timeout: 180000,
    },
  ],
});
