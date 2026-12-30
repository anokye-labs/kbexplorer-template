import { expect, test } from '@playwright/test';
import { templateDescriptor as briefDescriptor } from '../../packages/template-brief/src/template';
import { templateDescriptor as fieldGuideDescriptor } from '../../packages/template-field-guide/src/template';
import { createAtlasAdapter, createBriefAdapter } from './adapters';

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
  const adapter = createAtlasAdapter(page);
  await adapter.open({
    query: 'responsive layout',
    nodeTitle: 'Style System',
    relatedNodeTitle: 'Bump eslint',
  });
  await adapter.waitReady();
  await expect(page.getByText('Page not found', { exact: false })).toHaveCount(0);
  await expectNoOverflow(page);
});

test('Atlas adapter searches, opens a node and follows a related link', async ({ page }) => {
  const adapter = createAtlasAdapter(page);
  await adapter.open({ query: 'readme', nodeTitle: 'README', relatedNodeTitle: '' });
  await adapter.waitReady();
  expect((await adapter.search('readme')).length).toBeGreaterThan(0);
  const title = await adapter.openNode('readme');
  await expect(page).toHaveURL(/#\/node\/readme/);
  const related = await adapter.navigateRelated();
  expect(related).not.toBe(title);
  await expect(page).not.toHaveURL(/#\/node\/readme$/);
});

test('Brief exposes its public descriptor journey without overflow', async ({ page }) => {
  const adapter = createBriefAdapter(page);
  await adapter.open({
    query: 'responsive layout',
    nodeTitle: 'Style System',
    relatedNodeTitle: 'Bump eslint',
  });
  await adapter.waitReady();
  await expect(page.getByText(briefDescriptor.summary, { exact: false })).toBeVisible();
  await expectNoOverflow(page);
});

test('Brief adapter opens the requested signal by its node ID', async ({ page }) => {
  const adapter = createBriefAdapter(page);
  await adapter.open({ query: '', nodeTitle: '', relatedNodeTitle: '' });
  await adapter.waitReady();
  const card = page.locator('.signal-card').nth(1);
  const id = (await card.getAttribute('data-testid'))?.slice('signal-'.length);
  const title = await card.locator('.signal-title').innerText();
  expect(id).toBeTruthy();
  expect(await adapter.openNode(id!)).toBe(title);
});

test('Field Guide exposes its public descriptor journey without overflow', async ({ page }) => {
  await page.goto('http://127.0.0.1:4176/');
  const heading = page.getByRole('heading', { name: fieldGuideDescriptor.title, exact: false }).first();
  await expect(heading).toBeVisible();
  await expect(page.getByText(fieldGuideDescriptor.summary, { exact: false })).toBeVisible();
  await expectNoOverflow(page);
});
