import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

test('the replayed Pages badge displays both labels without clipping or overlap', async ({ page }) => {
  const svg = readFileSync('tests/golden/fixtures/github-pages-badge.svg', 'utf8');
  await page.setContent(svg);
  const badge = await page.locator('svg').boundingBox();
  const label = await page.locator('svg text').filter({ hasText: 'Deploy to GitHub Pages' }).last().boundingBox();
  const status = await page.locator('svg text').filter({ hasText: 'passing' }).last().boundingBox();

  if (!badge || !label || !status) throw new Error('Badge labels are not visible');
  expect(label.x).toBeGreaterThanOrEqual(badge.x);
  expect(label.x + label.width).toBeLessThanOrEqual(status.x);
  expect(status.x + status.width).toBeLessThanOrEqual(badge.x + badge.width);
});
