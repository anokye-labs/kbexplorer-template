import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const scenario = (globalThis as typeof globalThis & {
  process?: { env?: Record<string, string | undefined> };
}).process?.env?.TWIN_SCENARIO;

const repositoryUrl = 'http://127.0.0.1:3456/repos/anokye-labs/kbexplorer-template';

async function holdNextRepositoryRequest(page: Page) {
  let releaseRequest!: () => void;
  let requestStarted!: () => void;
  let holdNext = true;
  const held = new Promise<void>(resolve => { releaseRequest = resolve; });
  const started = new Promise<void>(resolve => { requestStarted = resolve; });

  await page.route(repositoryUrl, async route => {
    if (!holdNext) return route.continue();
    holdNext = false;
    requestStarted();
    await held;
    await route.continue();
  });

  return {
    started,
    release: releaseRequest,
    remove: () => page.unroute(repositoryUrl),
  };
}

test('shared Twin recovery scenario keeps the guide visible, accessible, and recoverable', async ({ page }) => {
  test.skip(!['slow', 'empty-repo', 'missing-repo'].includes(scenario ?? ''), 'run via test:e2e:scenarios');

  const checkAccessibility = async () => {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  };

  await page.goto('/');
  if (scenario === 'slow') {
    await expect(page.getByRole('heading', { name: 'Preparing your guide' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Loading knowledge base');
    await checkAccessibility();
    await expect(page.getByRole('searchbox', { name: 'Find a topic' })).toBeVisible({ timeout: 30000 });
    await checkAccessibility();
    return;
  }

  if (scenario === 'empty-repo') {
    await expect(page.getByRole('heading', { name: 'Find your way through the knowledge base.' })).toBeVisible();
    const emptyState = page.getByText('No chapters yet.');
    await expect(emptyState).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try loading again' })).toBeVisible();
    await checkAccessibility();
    const retryRequest = await holdNextRepositoryRequest(page);
    try {
      await page.getByRole('button', { name: 'Try loading again' }).focus();
      await page.keyboard.press('Enter');
      await retryRequest.started;
      await expect(page.getByRole('heading', { name: 'Preparing your guide' })).toBeFocused();
      retryRequest.release();
      await expect(page.getByRole('heading', { name: 'Find your way through the knowledge base.' })).toBeVisible();
      await expect(emptyState).toBeVisible();
      await checkAccessibility();
    } finally {
      retryRequest.release();
      await retryRequest.remove();
    }
    return;
  }

  await expect(page.getByRole('heading', { name: 'The guide could not be loaded' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Repository metadata could not be loaded');
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await checkAccessibility();
  const retryRequest = await holdNextRepositoryRequest(page);
  try {
    await retry.focus();
    await page.keyboard.press('Enter');
    await retryRequest.started;
    await expect(page.getByRole('heading', { name: 'Preparing your guide' })).toBeFocused();
    retryRequest.release();
    await expect(page.getByRole('heading', { name: 'The guide could not be loaded' })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Repository metadata could not be loaded');
    await checkAccessibility();
  } finally {
    retryRequest.release();
    await retryRequest.remove();
  }
});
