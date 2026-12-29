import { expect, test } from '@playwright/test';

test('standalone app describes its unconnected state', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('not connected');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('guided path, related branch and return preserve context', async ({ page }) => {
  await page.goto('/test/fixture.html');
  await page.getByRole('button', { name: 'Explore Start here' }).click();
  await expect(page.getByRole('heading', { name: 'Start here' })).toBeFocused();
  await page.getByRole('button', { name: 'Introduction' }).click();
  await expect(page.getByText('Supporting material for Introduction.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Next on your path' })).toBeVisible();
  await page.getByRole('button', { name: 'A concept' }).click();
  await expect(page.getByRole('heading', { name: 'A concept' })).toBeFocused();
  await page.getByRole('button', { name: 'Back to previous step' }).click();
  await expect(page.getByRole('heading', { name: 'Introduction' })).toBeFocused();
  await page.getByRole('button', { name: 'Set up' }).click();
  await expect(page.getByRole('heading', { name: 'Set up' })).toBeVisible();
  await page.getByRole('button', { name: 'Guide home' }).click();
  await expect(page.getByLabel('Find a topic')).toBeVisible();
});

test('title filtering and recovery work with keyboard', async ({ page }) => {
  await page.goto('/test/fixture.html?state=error');
  await expect(page.getByRole('alert')).toContainText('Could not load');
  await page.getByRole('button', { name: 'Try again' }).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Find a topic').fill('concept');
  await page.getByRole('button', { name: 'A concept' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'A concept' })).toBeFocused();
  await page.goto('/test/fixture.html?state=empty');
  await expect(page.getByText('No chapters yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Try loading again' }).click();
  await expect(page.getByLabel('Find a topic')).toBeVisible();
  await page.goto('/test/fixture.html?state=loading');
  await expect(page.getByRole('status')).toContainText('Loading');
});

for (const width of [375, 900, 1280]) {
  test(`guide remains usable without horizontal overflow at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/test/fixture.html');
    await page.getByRole('button', { name: 'Explore Start here' }).click();
    await page.getByRole('button', { name: 'Introduction' }).click();
    await expect(page.getByText('Supporting material for Introduction.')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}
