import { expect, test } from '@playwright/test';

test('mounts bundled content while the GitHub API is rate limited', async ({ page }) => {
  const githubRequests: string[] = [];
  await page.route(/github(usercontent)?\.com/, route => {
    githubRequests.push(route.request().url());
    return route.fulfill({
      status: 403,
      headers: { 'x-ratelimit-remaining': '0', 'access-control-allow-origin': '*' },
      json: { message: 'API rate limit exceeded' },
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Explore Basics' }).click();
  await page.getByRole('button', { name: /Bundled orientation/ }).first().click();

  await expect(page.getByRole('heading', { name: 'Bundled orientation', level: 1 })).toBeVisible();
  await expect(page.getByText('rate-limited visitors')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  expect(githubRequests).toEqual([]);
});
