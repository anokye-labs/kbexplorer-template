import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/templates',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  reporter: 'list',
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
      command: 'npm run preview --workspace @anokye-labs/kbexplorer-template-atlas -- --host 127.0.0.1 --port 4175 --strictPort',
      url: 'http://127.0.0.1:4175',
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
    },
    {
      command: 'npm run preview --workspace @anokye-labs/kbexplorer-template-brief -- --host 127.0.0.1 --port 4174 --strictPort',
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
    },
    {
      command: 'npm run preview --workspace @anokye-labs/kbexplorer-template-field-guide -- --host 127.0.0.1 --port 4176 --strictPort',
      url: 'http://127.0.0.1:4176',
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
    },
    {
      command: 'node twins/github/server.js',
      url: 'http://127.0.0.1:3456/health',
      reuseExistingServer: !process.env.CI,
      timeout: 10000,
    },
  ],
});
