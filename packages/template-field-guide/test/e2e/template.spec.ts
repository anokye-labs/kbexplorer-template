import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('renders the template at desktop and mobile widths', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Guided Field Guide' })).toBeVisible();
  await expect(page.getByText('Scaffolded field-guide presentation template consuming shared contracts only.')).toBeVisible();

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
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

test('first content arrives within the desktop/mobile budget', async ({ page }) => {
  const started = Date.now();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Guided Field Guide' })).toBeVisible();
  expect(Date.now() - started).toBeLessThanOrEqual(page.viewportSize()?.width === 390 ? 3500 : 2500);
});
