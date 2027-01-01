import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test',
  testMatch: '**/*.spec.ts',
  snapshotPathTemplate: '{testDir}/visuals/{arg}{ext}',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4176',
    headless: true,
  },
  projects: [
    {
      name: 'bundled-chromium',
      testMatch: '**/bundled.spec.ts',
      use: { browserName: 'chromium', baseURL: 'http://127.0.0.1:4177' },
    },
    {
      name: 'field-guide-chromium',
      testMatch: '**/field-guide.spec.ts',
      use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'desktop-chromium',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'tablet-chromium',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { browserName: 'chromium', viewport: { width: 768, height: 1024 } },
    },
    {
      name: 'mobile-chromium',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 } },
    },
    {
      name: 'desktop-firefox',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { browserName: 'firefox', viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'tablet-firefox',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { browserName: 'firefox', viewport: { width: 768, height: 1024 } },
    },
    {
      name: 'mobile-firefox',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { browserName: 'firefox', viewport: { width: 390, height: 844 } },
    },
    {
      name: 'desktop-webkit',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { browserName: 'webkit', viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'tablet-webkit',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { browserName: 'webkit', viewport: { width: 768, height: 1024 } },
    },
    {
      name: 'mobile-webkit',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { browserName: 'webkit', viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [
    {
      command: 'node ../../twins/github/server.js',
      url: 'http://127.0.0.1:3456/health',
      reuseExistingServer: !process.env.CI && !process.env.TWIN_SCENARIO,
    },
    {
      command: 'npm run preview -- --host 127.0.0.1 --port 4176 --strictPort',
      url: 'http://127.0.0.1:4176',
      reuseExistingServer: !process.env.CI && !process.env.TWIN_SCENARIO,
      timeout: 60000,
    },
    {
      command: 'npm run preview -- --mode bundled --host 127.0.0.1 --port 4177 --strictPort',
      url: 'http://127.0.0.1:4177',
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
    },
  ],
});
