import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('renders the template at desktop and mobile widths', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Explore the Graph' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Browse All Nodes' })).toBeVisible();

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
  await expect(page.getByRole('button', { name: 'Explore the Graph' })).toBeVisible();
  const results = await new AxeBuilder({ page })
    .exclude('i[data-tabster-dummy]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

test('Browse All Nodes opens the graph overview', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Browse All Nodes' }).click();
  await expect(page).toHaveURL(/#\/overview$/);
  await expect(page.getByText(/\d+ nodes · \d+ edges · \d+ clusters/)).toBeVisible();
});

test('shared Twin load, search, deep dive, and related navigation journey', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Explore the Graph' })).toBeVisible({ timeout: 30000 });

  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('search-dialog')).toBeVisible();
  const input = page.getByTestId('search-input');
  await input.fill('Cluster group collapse');
  await expect(page.getByTestId('search-result-0')).toBeVisible({ timeout: 10000 });
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(/\/#\/node\//, { timeout: 10000 });
  await expect(page.locator('.kb-prose')).toBeVisible({ timeout: 10000 });
  if (testInfo.project.name.startsWith('mobile')) {
    await page.goBack();
    await expect(page).toHaveURL(/#\/node\/home/, { timeout: 10000 });
    return;
  }
  const relatedLabel = page.getByText('Related', { exact: true }).first();
  await expect(relatedLabel).toBeVisible({ timeout: 10000 });
  const relatedLink = relatedLabel.locator('..').locator('a[href*="#/node/"]').first();
  await expect(relatedLink).toBeVisible();
  const target = new URL((await relatedLink.getAttribute('href'))!, page.url()).href;
  expect(target).not.toBe(page.url());
  await relatedLink.click();
  await expect(page).toHaveURL(target, { timeout: 10000 });
});

test('shared Twin failure exposes retry and recovers when the twin returns', async ({ page }) => {
  let unavailable = true;
  await page.route('http://127.0.0.1:3457/**', route => {
    if (unavailable) return route.abort();
    return route.continue();
  });

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 30000 });
  unavailable = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('button', { name: 'Explore the Graph' })).toBeVisible({ timeout: 30000 });
});
