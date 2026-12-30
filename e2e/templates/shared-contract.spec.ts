import { expect, test } from '@playwright/test';
import { templateDescriptor as atlasDescriptor } from '../../packages/template-atlas/src/template';
import { templateDescriptor as briefDescriptor } from '../../packages/template-brief/src/template';
import { templateDescriptor as fieldGuideDescriptor } from '../../packages/template-field-guide/src/template';

async function verifyTemplate(page: import('@playwright/test').Page, url: string, heading: string, summary: string) {
  await page.goto(url);
  await expect(page.getByRole('heading', { name: heading, exact: false }).first()).toBeVisible();
  await expect(page.getByText(summary, { exact: false }).first()).toBeVisible();

  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(widths.document).toBeLessThanOrEqual(widths.viewport);
}

test('Atlas exposes its public descriptor journey without overflow', async ({ page }) => {
  await verifyTemplate(
    page,
    'http://127.0.0.1:4175/',
    atlasDescriptor.title,
    atlasDescriptor.summary,
  );
});

test('Brief exposes its public descriptor journey without overflow', async ({ page }) => {
  await verifyTemplate(
    page,
    'http://127.0.0.1:4174/',
    `${briefDescriptor.title}.`,
    briefDescriptor.summary,
  );
});

test('Field Guide exposes its public descriptor journey without overflow', async ({ page }) => {
  await verifyTemplate(
    page,
    'http://127.0.0.1:4176/',
    fieldGuideDescriptor.title,
    fieldGuideDescriptor.summary,
  );
});
