import { expect, test } from '@playwright/test';
import { performance } from 'node:perf_hooks';

test('loads the guide through the browser Engine and navigates fixture-backed chapters', async ({ page }) => {
  const apiRequest = page.waitForRequest(request =>
    request.url().startsWith('http://127.0.0.1:3456/repos/anokye-labs/kbexplorer-template/'),
  );
  const liveGitHubRequests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).hostname === 'api.github.com') {
      liveGitHubRequests.push(request.url());
    }
  });

  await page.goto('/');
  await apiRequest;
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByLabel('Find a topic')).toBeVisible({ timeout: 30000 });
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main-content$/);

  const firstChapter = page.locator('.chapter-card').first();
  await expect(firstChapter).toBeVisible();
  const chapterTitle = await firstChapter.locator('h2').textContent();
  await page.getByRole('button', { name: /^Explore / }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: chapterTitle! })).toBeFocused();
  const firstTopic = page.locator('.path-list button').first();
  await expect(firstTopic).toBeVisible();
  const topicTitle = (await firstTopic.textContent())?.replace(/\s*→\s*$/, '').trim();
  await firstTopic.click();
  await expect(page.getByRole('heading', { level: 1, name: topicTitle! })).toBeFocused();
  expect(liveGitHubRequests).toEqual([]);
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

test('search context returns after opening a topic and the current breadcrumb is identified', async ({ page }) => {
  await page.goto('/test/fixture.html');
  const search = page.getByRole('searchbox', { name: 'Find a topic' });
  await search.fill('concept');
  await expect(page.getByRole('status')).toHaveText('1 topic found.');
  await page.getByRole('button', { name: 'A concept' }).click();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByText('A concept')).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Back to previous step' }).click();
  await expect(search).toHaveValue('concept');
  await expect(page.getByRole('status')).toHaveText('1 topic found.');
});

test('home and chapter layouts match visual baselines', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/test/fixture.html');
  await expect(page.getByRole('button', { name: 'Explore Start here' })).toBeVisible();
  await expect(page).toHaveScreenshot('field-guide-home.png', {
    fullPage: true,
    animations: 'disabled',
    maxDiffPixelRatio: 0.05,
  });

  await page.getByRole('button', { name: 'Explore Start here' }).click();
  await page.getByRole('button', { name: 'Introduction' }).click();
  await expect(page.getByText('Supporting material for Introduction.')).toBeVisible();
  await expect(page).toHaveScreenshot('field-guide-chapter.png', {
    fullPage: true,
    animations: 'disabled',
    maxDiffPixelRatio: 0.05,
  });
});

test('initial chapters become interactive within the 5-second budget', async ({ page }) => {
  const startedAt = performance.now();
  await page.goto('/');
  await expect(page.locator('.chapter-card').first()).toBeVisible({ timeout: 5000 });
  expect(performance.now() - startedAt, 'first chapter should be visible after loading the configured graph').toBeLessThan(5000);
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
