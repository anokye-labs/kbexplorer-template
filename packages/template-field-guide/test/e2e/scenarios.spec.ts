import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const scenario = (globalThis as typeof globalThis & {
  process?: { env?: Record<string, string | undefined> };
}).process?.env?.TWIN_SCENARIO;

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
    await page.getByRole('button', { name: 'Try loading again' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Preparing your guide' })).toBeFocused();
    await expect(emptyState).toBeVisible();
    await checkAccessibility();
    return;
  }

  await expect(page.getByRole('heading', { name: 'The guide could not be loaded' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Repository metadata could not be loaded');
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await checkAccessibility();
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Preparing your guide' })).toBeFocused();
  await expect(page.getByRole('alert')).toContainText('Repository metadata could not be loaded');
  await checkAccessibility();
});
