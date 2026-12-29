import { readFileSync } from 'node:fs';
import { test, expect, type Route } from '@playwright/test';
import { routeWikipediaSummaryApi } from '../scripts/wikipedia-summary-route.mjs';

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

test('Wikipedia summary replay does not intercept unrelated image requests', async ({ page }) => {
  const context = page.context();
  const headers = { 'access-control-allow-origin': '*' };
  await context.route('https://en.wikipedia.org/**', (route) =>
    route.fulfill({ status: 200, headers, body: 'other asset' }));
  await routeWikipediaSummaryApi(context, (route: Route) =>
    route.fulfill({ status: 200, headers, body: 'summary fixture' }));

  await page.goto('/');
  const responses = await page.evaluate(async () => Promise.all([
    fetch('https://en.wikipedia.org/api/rest_v1/page/summary/Example').then((r) => r.text()),
    fetch('https://en.wikipedia.org/wiki/Special:FilePath/Example.svg').then((r) => r.text()),
  ]));
  expect(responses).toEqual(['summary fixture', 'other asset']);
});
