import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const conceptTitle = 'Cluster group collapse — collapse cluster into summary node';

test('renders the guided home view without horizontal overflow across breakpoints', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Find your way through the knowledge base.' })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible();
  await expect(page.locator('.chapter-card').first()).toBeVisible();

  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const widths = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(widths.document).toBeLessThanOrEqual(widths.viewport);
  }
});

test('has no WCAG 2.2 A/AA accessibility violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible();
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

test('shared Twin journey uses hierarchy and related topics for a keyboard-guided learning path', async ({ page, browserName }) => {
  const checkAccessibility = async () => {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  };

  await page.goto('/');
  const search = page.getByRole('searchbox', { name: 'Find a topic' });
  await expect(search).toBeVisible();
  await checkAccessibility();
  const skipLink = page.getByRole('link', { name: 'Skip to content' });
  if (browserName === 'chromium') {
    await page.keyboard.press('Tab');
  } else {
    await skipLink.focus();
  }
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(search).toBeFocused();
  await page.keyboard.type('Cluster group collapse');
  await page.keyboard.press('Tab');
  const concept = page.getByRole('button', { name: conceptTitle, exact: true });
  await expect(concept).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: conceptTitle, exact: true })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Supporting evidence' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Problem →', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Next steps' })).toBeVisible();
  await checkAccessibility();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Problem →', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Problem', exact: true })).toBeFocused();
  await checkAccessibility();
  const nextStep = page.getByRole('button', { name: 'README →', exact: true });
  for (let tab = 0; tab < 12; tab++) {
    if (await nextStep.evaluate(element => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(nextStep).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'README', exact: true })).toBeFocused();
});

test('keeps journey interaction under 200ms and cumulative layout shift under 0.1 in the reduced profile', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Network and CPU emulation requires Chromium DevTools Protocol');

  await page.addInitScript(() => {
    const shifts: { value: number; sources: unknown[] }[] = [];
    (window as Window & { __fieldGuideLayoutShifts?: { value: number; sources: unknown[] }[] }).__fieldGuideLayoutShifts = shifts;
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
          sources?: {
            node?: Node;
            previousRect: DOMRectReadOnly;
            currentRect: DOMRectReadOnly;
          }[];
        };
        if (!shift.hadRecentInput) {
          shifts.push({
            value: shift.value,
            sources: shift.sources?.map(({ node, previousRect, currentRect }) => ({
              node: node instanceof Element
                ? `${node.tagName.toLowerCase()}.${String((node as HTMLElement).className)}`
                : node?.nodeName ?? 'unknown',
              previous: { x: previousRect.x, y: previousRect.y, width: previousRect.width, height: previousRect.height },
              current: { x: currentRect.x, y: currentRect.y, width: currentRect.width, height: currentRect.height },
            })) ?? [],
          });
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

  const cdp = await page.context().newCDPSession(page);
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
  const search = page.getByRole('searchbox', { name: 'Find a topic' });
  await expect(search).toBeVisible({ timeout: 30000 });
  const cls = await page.evaluate(async () => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const shifts = (window as Window & { __fieldGuideLayoutShifts?: { value: number; sources: unknown[] }[] }).__fieldGuideLayoutShifts;
    if (!shifts) throw new Error('Expected the layout-shift observer to be installed');
    return {
      value: shifts.reduce((total, shift) => total + shift.value, 0),
      entries: shifts,
    };
  });
  expect(cls.value, `Layout shift entries: ${JSON.stringify(cls.entries)}`).toBeLessThanOrEqual(0.1);

  const interactionMs = await search.evaluate(async input => {
    if (!(input instanceof HTMLInputElement)) throw new Error('Expected the search input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!setter) throw new Error('Expected the native input value setter');
    const startedAt = performance.now();
    setter.call(input, 'Cluster group collapse');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return performance.now() - startedAt;
  });
  expect(interactionMs).toBeLessThanOrEqual(200);
  await expect(page.getByRole('button', { name: conceptTitle, exact: true })).toBeVisible();
  await page.getByRole('button', { name: conceptTitle, exact: true }).click();
  await expect(page.getByRole('heading', { name: conceptTitle, exact: true })).toBeVisible();
});

test('retry recovers after a transient browser Engine chunk failure', async ({ page }) => {
  // Fail every attempt until the user retries: some browsers re-import on their own.
  let failing = true;
  let engineChunkRequests = 0;
  await page.route('**/assets/browser-*.js', route => {
    engineChunkRequests += 1;
    return failing ? route.abort() : route.continue();
  });

  await page.goto('/');
  await expect(page.getByRole('alert')).toBeVisible();
  const requestsBeforeRetry = engineChunkRequests;
  failing = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible({ timeout: 20000 });
  expect(engineChunkRequests).toBeGreaterThan(requestsBeforeRetry);
});

test('retry still reloads when re-fetching a preloaded module stalls', async ({ page }) => {
  let refetchStalled = false;
  await page.route('**/assets/browser-*.js', route => {
    // Only the retry's re-fetch is a `fetch`; leave it unanswered.
    if (route.request().resourceType() === 'fetch') {
      refetchStalled = true;
      return;
    }
    return refetchStalled ? route.continue() : route.abort();
  });

  await page.goto('/');
  const retry = page.getByRole('button', { name: 'Try again' });
  const search = page.getByRole('searchbox', { name: 'Find a topic' });
  await expect(retry).toBeVisible();
  const reloaded = page.waitForEvent('load', { timeout: 20000 });
  await retry.click();
  await reloaded;
  expect(refetchStalled).toBe(true);
  // A browser that kept the failed response offers another retry instead.
  await expect(search.or(retry)).toBeVisible();
  if (await retry.isVisible()) await retry.click();
  await expect(search).toBeVisible({ timeout: 20000 });
});

test('keeps the loading state visible while live repository data is delayed', async ({ page }) => {
  let releaseRequest!: () => void;
  let requestStarted!: () => void;
  const held = new Promise<void>(resolve => { releaseRequest = resolve; });
  const request = new Promise<void>(resolve => { requestStarted = resolve; });
  let delayed = false;
  const repositoryUrl = 'http://127.0.0.1:3456/repos/anokye-labs/kbexplorer-template';
  await page.route(repositoryUrl, async route => {
    if (!delayed) {
      delayed = true;
      requestStarted();
      await held;
    }
    await route.continue();
  });

  try {
    await page.goto('/');
    await request;
    await expect(page.getByRole('heading', { name: 'Preparing your guide' })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toHaveCount(0);
    releaseRequest();
    await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible();
  } finally {
    releaseRequest();
    await page.unroute(repositoryUrl);
  }
});
