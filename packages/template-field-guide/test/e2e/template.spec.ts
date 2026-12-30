import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('renders the guided home view without horizontal overflow across breakpoints', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Find your way through the knowledge base.' })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible();
  await expect(page.locator('.chapter-card').first()).toBeVisible();

  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const widths = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(widths.document).toBeLessThanOrEqual(widths.viewport);
  }
});

test('has no WCAG 2.2 A/AA accessibility violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible();
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

test('keeps the loading state visible while live repository data is delayed', async ({ page }) => {
  let releaseRequest!: () => void;
  let requestStarted!: () => void;
  const held = new Promise<void>(resolve => { releaseRequest = resolve; });
  const request = new Promise<void>(resolve => { requestStarted = resolve; });
  let delayed = false;
  const repositoryUrl = 'http://127.0.0.1:3456/repos/anokye-labs/kbexplorer-template';
  await page.route(repositoryUrl, async route => {
    if (!delayed) {
      delayed = true;
      requestStarted();
      await held;
    }
    await route.continue();
  });

  try {
    await page.goto('/');
    await request;
    await expect(page.getByRole('heading', { name: 'Preparing your guide' })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toHaveCount(0);
    releaseRequest();
    await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible();
  } finally {
    releaseRequest();
    await page.unroute(repositoryUrl);
  }
});
