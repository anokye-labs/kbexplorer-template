import { test, expect } from '@playwright/test';

test('a malformed node link still offers a way home', async ({ page }) => {
  await page.goto('/#/node/100%');
  await expect(page.getByText('Node not found')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/#\/node\/100%$/);
  await page.locator('a[href="#/"]').filter({ hasText: 'Home' }).click();
  await expect(page).toHaveURL(/#\/node\/home$/);
  expect(await page.pageErrors()).toEqual([]);
});

test('a malformed hash change leaves browser navigation working', async ({ page }) => {
  await page.goto('/#/node/readme');
  await expect(page.locator('.kb-prose')).toBeVisible();
  await page.evaluate(() => { window.location.hash = '#/node/%E0%A4'; });
  await expect(page.getByText('Node not found')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.kb-prose')).toBeVisible();
  expect(await page.pageErrors()).toEqual([]);
});

test('a literal %2F in a file name does not open a different file', async ({ page }) => {
  await page.goto('/#/node/file-src%252FApp.tsx');
  await expect(page.getByText('No node with id "file-src%2FApp.tsx" exists in this knowledge base.')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/#\/node\/file-src%252FApp\.tsx$/);
});
