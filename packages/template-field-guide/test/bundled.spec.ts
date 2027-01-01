import { expect, test } from '@playwright/test';

const githubFailures = {
  'rate limited (403)': { status: 403, message: 'API rate limit exceeded' },
  'rate limited (429)': { status: 429, message: 'Too many requests' },
  'unreachable (network failure)': null,
};

for (const [condition, failure] of Object.entries(githubFailures)) {
  test(`mounts bundled content while the GitHub API is ${condition}`, async ({ page }) => {
    const githubRequests: string[] = [];
    await page.route(/github(usercontent)?\.com/, route => {
      githubRequests.push(route.request().url());
      if (!failure) return route.abort('internetdisconnected');
      return route.fulfill({
        status: failure.status,
        headers: { 'x-ratelimit-remaining': '0', 'access-control-allow-origin': '*' },
        json: { message: failure.message },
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
}

test('retry reloads a page with a missing snapshot', async ({ page }) => {
  let requests = 0;
  let navigations = 0;
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
  await page.route('**/assets/field-guide-snapshot-*.json', route => {
    requests++;
    return requests === 1 ? route.fulfill({ status: 404 }) : route.continue();
  });

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Explore Basics' })).toBeVisible();
  expect(requests).toBe(2);
  expect(navigations).toBe(2);
});

test('retry fetches a temporarily unavailable snapshot without reloading', async ({ page }) => {
  let requests = 0;
  let navigations = 0;
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
  await page.route('**/assets/field-guide-snapshot-*.json', route => {
    requests++;
    return requests === 1 ? route.fulfill({ status: 503 }) : route.continue();
  });

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Explore Basics' })).toBeVisible();
  expect(requests).toBe(2);
  expect(navigations).toBe(1);
});
