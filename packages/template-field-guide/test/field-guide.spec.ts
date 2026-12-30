import { expect, test } from '@playwright/test';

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
  await expect(page.getByRole('heading', { name: 'Next steps' })).toBeVisible();
  await page.getByRole('button', { name: 'A concept' }).click();
  await expect(page.getByRole('heading', { name: 'A concept' })).toBeFocused();
  await page.getByRole('button', { name: 'Back to previous step' }).click();
  await expect(page.getByRole('heading', { name: 'Introduction' })).toBeFocused();
  await page.getByRole('button', { name: 'Start here' }).click();
  await expect(page.getByRole('heading', { name: 'Start here' })).toBeFocused();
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
  await expect(page.getByRole('heading', { name: 'Preparing your guide' })).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event('fixture:finish-retry')));
  await expect(page.getByRole('heading', { name: 'Find your way through the knowledge base.' })).toBeFocused();
  await page.getByLabel('Find a topic').fill('concept');
  await page.getByRole('button', { name: 'A concept' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'A concept' })).toBeFocused();
  await page.goto('/test/fixture.html?state=empty');
  await expect(page.getByText('No chapters yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Try loading again' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Preparing your guide' })).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event('fixture:finish-retry')));
  await expect(page.getByRole('heading', { name: 'Find your way through the knowledge base.' })).toBeFocused();
  await page.goto('/test/fixture.html?state=loading');
  await expect(page.getByRole('status')).toContainText('Loading');
});

test('keyboard retry does not steal focus after the user moves elsewhere', async ({ page }) => {
  await page.goto('/test/fixture.html?state=error');
  await page.getByRole('button', { name: 'Try again' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Preparing your guide' })).toBeFocused();
  const skipLink = page.getByRole('link', { name: 'Skip to content' });
  await skipLink.focus();
  await page.evaluate(() => window.dispatchEvent(new Event('fixture:finish-retry')));
  await expect(page.getByLabel('Find a topic')).toBeVisible();
  await expect(skipLink).toBeFocused();
});

test('failed repository retrieval shows an error and retry loads through the Engine adapter', async ({ page }) => {
  const repositoryApi = '**/repos/anokye-labs/kbexplorer-template**';
  await page.route(repositoryApi, route => route.fulfill({
    status: 404,
    contentType: 'application/json',
    body: JSON.stringify({ message: 'Not Found' }),
  }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Repository metadata could not be loaded');
  await page.unroute(repositoryApi);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByLabel('Find a topic')).toBeVisible({ timeout: 5000 });
});

test('retry recovers after a transient browser Engine chunk failure', async ({ page }) => {
  let engineChunkRequests = 0;
  await page.route('**/assets/browser-*.js', route => {
    engineChunkRequests += 1;
    return engineChunkRequests === 1 ? route.abort() : route.continue();
  });

  await page.goto('/');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible({ timeout: 30000 });
  expect(engineChunkRequests).toBeGreaterThan(1);
});

test('loads available repository content when only metadata retrieval fails', async ({ page }) => {
  let metadataRequests = 0;
  await page.route('http://127.0.0.1:3456/repos/anokye-labs/kbexplorer-template', route => {
    metadataRequests += 1;
    return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/');
  await expect(page.locator('.chapter-card').first()).toBeVisible({ timeout: 30000 });
  expect(metadataRequests).toBeGreaterThan(0);
});

test('keyboard home-link focus outline meets 3:1 non-text contrast', async ({ page }) => {
  await page.goto('/test/fixture.html');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const homeLink = page.getByRole('button', { name: 'Guided Field Guide' });
  await expect(homeLink).toBeFocused();

  const contrast = await homeLink.evaluate(element => {
    const styles = getComputedStyle(element);
    const background = getComputedStyle(element.parentElement!).backgroundColor;
    const luminance = (color: string) => {
      const channels = color.match(/[\d.]+/g)?.map(Number) ?? [];
      if (channels.length !== 3) return 0;
      const [red, green, blue] = channels.map(value => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const outlineLuminance = luminance(styles.outlineColor);
    const backgroundLuminance = luminance(background);
    return {
      ratio: (Math.max(outlineLuminance, backgroundLuminance) + 0.05)
        / (Math.min(outlineLuminance, backgroundLuminance) + 0.05),
      style: styles.outlineStyle,
      width: Number.parseFloat(styles.outlineWidth),
    };
  });
  expect(contrast.style).toBe('solid');
  expect(contrast.width).toBeGreaterThan(0);
  expect(contrast.ratio).toBeGreaterThanOrEqual(3);
});

test('search context returns after opening a topic and the current breadcrumb is identified', async ({ page }) => {
  await page.goto('/test/fixture.html');
  const search = page.getByRole('searchbox', { name: 'Find a topic' });
  const status = page.getByRole('status');
  await expect(status).toBeAttached();
  await expect(status).toBeEmpty();
  await search.fill('concept');
  await expect(status).toHaveText('1 topic found.');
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
    animations: 'disabled',
    maxDiffPixelRatio: 0.05,
  });

  await page.getByRole('button', { name: 'Explore Start here' }).click();
  await page.getByRole('button', { name: 'Introduction' }).click();
  await expect(page.getByText('Supporting material for Introduction.')).toBeVisible();
  await expect(page).toHaveScreenshot('field-guide-chapter.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.05,
  });
});

test('fully loaded chapters meet the desktop and mobile 4x CPU/Fast 3G budgets', async ({ browser }) => {
  test.setTimeout(180000);
  const profiles = [
    { name: 'desktop', viewport: { width: 1280, height: 800 }, budgetMs: 2500 },
    { name: 'mobile', viewport: { width: 390, height: 844 }, budgetMs: 3500 },
  ];
  const medians: { name: string; budgetMs: number; runs: number[]; medianMs: number }[] = [];

  for (const profile of profiles) {
    const runs: number[] = [];
    for (let run = 0; run < 5; run++) {
      const context = await browser.newContext({
        baseURL: 'http://127.0.0.1:4176',
        viewport: profile.viewport,
      });
      try {
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', {
          offline: false,
          latency: 150,
          downloadThroughput: 200 * 1024,
          uploadThroughput: 75 * 1024,
          connectionType: 'cellular3g',
        });
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'Find your way through the knowledge base.' })).toBeVisible({ timeout: 30000 });
        await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible({ timeout: 30000 });
        await expect(page.locator('.chapter-card').first()).toBeVisible({ timeout: 30000 });
        runs.push(await page.evaluate(() => performance.now()));
      } finally {
        await context.close();
      }
    }

    const sortedRuns = [...runs].sort((a, b) => a - b);
    medians.push({
      name: profile.name,
      budgetMs: profile.budgetMs,
      runs,
      medianMs: sortedRuns[2],
    });
  }

  const overBudget = medians.filter(result => result.medianMs > result.budgetMs);
  expect(
    overBudget,
    `Five-run results: ${medians.map(result =>
      `${result.name} ${result.medianMs.toFixed(0)}ms / ${result.budgetMs}ms (runs: ${result.runs.map(value => value.toFixed(0)).join(', ')}ms)`,
    ).join('; ')}`,
  ).toEqual([]);
});

test('long unbroken chapter and topic titles stay within mobile containers', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/test/fixture.html?state=long');
  const fits = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    for (const element of await page.locator('h1, .primary').all()) {
      expect(await element.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  };
  await fits();
  await page.getByRole('button', { name: /^Explore / }).click();
  await fits();
  await page.getByRole('button', { name: 'First topic' }).click();
  await fits();
  await page.getByRole('heading', { name: 'Next steps' }).waitFor();
  await expect(page.locator('.related-list button')).toHaveCount(1);
  await page.locator('.related-list button').click();
  await fits();
});

test('long search results wrap within their chapter card on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/test/fixture.html?state=long');
  await page.getByRole('searchbox', { name: 'Find a topic' }).fill('VeryLong');
  const result = page.locator('.chapter-card li button');
  await expect(result).toHaveCount(1);
  const bounds = await result.evaluate(element => {
    const button = element.getBoundingClientRect();
    const card = element.closest('.chapter-card')!.getBoundingClientRect();
    return {
      buttonFits: element.scrollWidth <= element.clientWidth,
      insideCard: button.left >= card.left && button.right <= card.right,
      pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    };
  });
  expect(bounds).toEqual({ buttonFits: true, insideCard: true, pageFits: true });
  await result.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('VeryLongUnbrokenTopicIdentifier'.repeat(4));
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
