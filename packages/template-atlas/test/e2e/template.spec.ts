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
