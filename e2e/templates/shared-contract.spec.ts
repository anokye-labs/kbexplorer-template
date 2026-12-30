import { expect, test } from '@playwright/test';
import { templateDescriptor as briefDescriptor } from '../../packages/template-brief/src/template';
import { templateDescriptor as fieldGuideDescriptor } from '../../packages/template-field-guide/src/template';

async function verifyTemplate(page: import('@playwright/test').Page, url: string, heading: string, summary: string) {
  await page.goto(url);
  await expect(page.getByRole('heading', { name: heading, exact: false }).first()).toBeVisible();
  await expect(page.getByText(summary, { exact: false }).first()).toBeVisible();
  await expectNoOverflow(page);
}

async function expectNoOverflow(page: import('@playwright/test').Page) {
  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(widths.document).toBeLessThanOrEqual(widths.viewport);
}

// Atlas is the full repository explorer, so its journey starts at the
// content-configured landing page rather than a descriptor-titled scaffold.
test('Atlas exposes its landing journey without overflow', async ({ page }) => {
  await page.goto('http://127.0.0.1:4175/');
  await expect(page.getByRole('button', { name: 'Explore the Graph' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Browse All Nodes' })).toBeVisible();
  await expectNoOverflow(page);
});

test('Brief exposes its public descriptor journey without overflow', async ({ page }) => {
  await verifyTemplate(
    page,
    'http://127.0.0.1:4174/',
    `${briefDescriptor.title}.`,
    briefDescriptor.summary,
  );
});

test('Field Guide exposes its graph-backed home journey without overflow', async ({ page }) => {
  await page.goto('http://127.0.0.1:4176/');
  await expect(page.getByRole('button', { name: fieldGuideDescriptor.title, exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Find your way through the knowledge base.' })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible();
  await expect(page.locator('.chapter-card').first()).toBeVisible();
  await expectNoOverflow(page);
});
