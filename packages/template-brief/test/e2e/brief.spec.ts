import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for (const failure of ['403', '429', 'network']) {
  test(`bundled repository content is available with GitHub ${failure}`, async ({ page }) => {
    let apiRequests = 0;
    await page.route(/https?:\/\/(api\.github\.com|127\.0\.0\.1:3456)\//, route => {
      apiRequests++;
      return failure === 'network'
        ? route.abort()
        : route.fulfill({
          status: Number(failure),
          headers: { 'x-ratelimit-remaining': '0' },
          body: '{"message":"API rate limit exceeded"}',
        });
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Execution Briefing.' })).toBeVisible();
    await expect(page.locator('.context-name')).toHaveText('brief-test-owner / brief-test-repo');
    await page.getByRole('searchbox', { name: 'Search signals and evidence' }).fill('#58');
    await expect(page.locator('.signal-row').getByRole('button', { name: /Cluster group collapse/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No work to brief yet' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'The briefing could not load' })).toHaveCount(0);
    expect(apiRequests).toBe(0);
  });
}

test('decision audit opens a source issue and preserves its context', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Execution Briefing.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Priority stream' })).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Search signals and evidence' });
  await search.fill('#58');
  const issue = page.locator('.signal-row').getByRole('button', { name: /Cluster group collapse/ });
  await expect(issue).toBeVisible();
  await issue.click();
  const evidencePanel = page.getByRole('complementary', { name: 'Evidence and follow-up' });
  await expect(evidencePanel).toContainText('#58');
  await expect(evidencePanel.getByRole('heading', { name: /Cluster group collapse/ })).toBeVisible();
});

test('keyword and issue search reaches a source record in the shared twin', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('searchbox', { name: 'Search signals and evidence' });
  await search.fill('collapse cluster into summary node');
  const keywordRecord = page.locator('.signal-row .signal-card')
    .filter({ hasText: '#58' })
    .filter({ hasText: /collapse cluster into summary node/i });
  await expect(keywordRecord).toBeVisible();
  await keywordRecord.click();
  const evidencePanel = page.getByRole('complementary', { name: 'Evidence and follow-up' });
  await expect(evidencePanel).toContainText('#58');

  await search.fill('#58');
  await expect(page.locator('.signal-row').getByRole('button', { name: /Cluster group collapse/ })).toBeVisible();
});

test('keyboard focus is visible and mobile layout does not overflow', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Execution Briefing.' })).toBeVisible();
  const skipLink = page.getByRole('link', { name: 'Skip to briefing' });
  if (browserName === 'chromium') {
    await page.keyboard.press('Tab');
  } else {
    await skipLink.focus();
  }
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main-content$/);

  const search = page.getByRole('searchbox', { name: 'Search signals and evidence' });
  await search.focus();
  const focusWidth = await search.locator('..').evaluate(element => getComputedStyle(element).outlineWidth);
  expect(Number.parseFloat(focusWidth)).toBeGreaterThanOrEqual(3);

  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(widths.document).toBeLessThanOrEqual(widths.viewport);

  for (const width of [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const responsiveWidths = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(responsiveWidths.document).toBeLessThanOrEqual(responsiveWidths.viewport);
  }
});

test('empty filter state offers a keyboard-operable recovery action', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('searchbox', { name: 'Search signals and evidence' });
  await search.fill('no matching source');
  await expect(page.getByRole('status')).toContainText('No signals match this view');
  await page.getByRole('button', { name: 'Clear filters' }).focus();
  await page.keyboard.press('Enter');
  await expect(search).toHaveValue('');
  await expect(page.locator('.signal-row').first()).toBeVisible();
});

test('large snapshots load more signals without restricting search', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.signal-row')).toHaveCount(40);
  await page.getByRole('button', { name: 'Show more signals' }).click();
  await expect(page.locator('.signal-row')).toHaveCount(80);
  await page.getByRole('searchbox', { name: 'Search signals and evidence' }).fill('#58');
  await expect(page.locator('.signal-row').getByRole('button', { name: /Cluster group collapse/ })).toBeVisible();
});

test('snapshot load errors show a retry action and recover when the chunk returns', async ({ page }) => {
  let unavailable = true;
  await page.route('**/*brief-snapshot-*.js', route => unavailable
    ? route.abort()
    : route.continue());

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'The briefing could not load' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('could not be loaded');
  await expect(page.getByRole('link', { name: 'Back to briefing overview' })).toHaveCount(0);

  unavailable = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Execution Briefing.' })).toBeVisible({ timeout: 20000 });
});

test('has no WCAG 2.2 A/AA accessibility violations', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

// These hard thresholds gate the local CDP profile; they are not evidence of
// the separately agreed live-data Fast 3G/4× CPU performance budgets.
test('gating CDP profile: desktop render and interaction thresholds', async ({ browser, browserName }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chromium', 'Desktop CDP profile runs once');
  test.skip(browserName !== 'chromium', 'CDP network and CPU emulation are Chromium-only');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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

  const started = Date.now();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Preparing your readout' })).toBeVisible();
  expect(Date.now() - started).toBeLessThanOrEqual(2500);

  await expect(page.getByRole('heading', { name: 'Execution Briefing.' })).toBeVisible({ timeout: 20000 });
  const search = page.getByRole('searchbox', { name: 'Search signals and evidence' });
  const interactionMs = await search.evaluate(async input => {
    if (!(input instanceof HTMLInputElement)) throw new Error('Expected the search input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!setter) throw new Error('Expected the native input value setter');
    const startedAt = performance.now();
    setter.call(input, 'collapse cluster into summary node');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return performance.now() - startedAt;
  });
  expect(interactionMs).toBeLessThanOrEqual(200);
  await expect(page.locator('.signal-row .signal-card')
    .filter({ hasText: '#58' })
    .filter({ hasText: /collapse cluster into summary node/i })).toBeVisible();
  const cls = await page.evaluate(() => performance.getEntriesByType('layout-shift').reduce((total, entry) => {
    const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
    return total + (shift.hadRecentInput ? 0 : shift.value);
  }, 0));
  expect(cls).toBeLessThanOrEqual(0.1);
  await context.close();
});

test('gating CDP profile: mobile first-content and viewport thresholds', async ({ browser, browserName }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-chromium', 'Mobile CDP profile runs once');
  test.skip(browserName !== 'chromium', 'CDP network and CPU emulation are Chromium-only');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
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

  const started = Date.now();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Preparing your readout' })).toBeVisible();
  expect(Date.now() - started).toBeLessThanOrEqual(3500);
  await expect(page.getByRole('heading', { name: 'Execution Briefing.' })).toBeVisible({ timeout: 20000 });
  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(widths.document).toBeLessThanOrEqual(widths.viewport);

  await context.close();
});
