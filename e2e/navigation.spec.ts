import { test, expect } from '@playwright/test';

test.describe('Navigation', () => {
  test('inline link navigates to target node', async ({ page }) => {
    await page.goto('/#/node/readme', { timeout: 60000 });
    await page.waitForSelector('.kb-prose', { timeout: 10000 });
    // Click an inline link — README has links like "graph engine"
    const link = page.locator('.kb-prose a[href*="#/node/"]').first();
    await expect(link).toBeVisible();
    const href = await link.getAttribute('href');
    await link.click();
    // Should navigate to the target node
    await expect(page).toHaveURL(new RegExp(href!.replace('#', '')));
    await expect(page.locator('.kb-prose')).toBeVisible({ timeout: 10000 });
  });

  test('node shortcuts respect modified and already handled keys', async ({ page }) => {
    await page.goto('/#/node/readme');
    await expect(page.locator('.kb-prose')).toBeVisible({ timeout: 10000 });
    const start = page.url();

    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page).toHaveURL(start);

    await page.evaluate(() => {
      document.addEventListener('keydown', e => e.preventDefault(), { once: true });
    });
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(start);

    await page.keyboard.press('ArrowRight');
    await expect(page).not.toHaveURL(start);
  });

  test('the theme menu owns its arrow keys', async ({ page }) => {
    await page.goto('/#/node/readme');
    const trigger = page.getByRole('button', { name: 'Choose theme' });
    await trigger.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();

    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/#\/node\/readme$/);
  });

  test('relocated source references navigate to legacy file identities', async ({ page }) => {
    await page.goto('/#/node/theme-system', { timeout: 60000 });
    const source = page.locator('.kb-prose .kb-file-link').filter({
      hasText: 'packages/template-atlas/src/hooks/useTheme.ts',
    });
    await expect(source).toBeVisible({ timeout: 10000 });
    await expect(source).toHaveAttribute('href', '#/node/file-src%2Fhooks%2FuseTheme.ts');
    await source.click();
    await expect(page).toHaveURL(/file-src%2Fhooks%2FuseTheme\.ts/);
    await expect(page.getByText('File · packages/template-atlas/src/hooks/useTheme.ts')).toBeVisible();
  });

  test('the original Atlas template file deep link remains valid', async ({ page }) => {
    await page.goto('/#/node/file-packages%2Ftemplate-atlas%2Fsrc%2Ftemplate.ts', { timeout: 60000 });
    await expect(page.getByText('File · packages/template-atlas/src/template.ts')).toBeVisible({ timeout: 10000 });
  });

  for (const name of ['App.tsx', 'main.tsx']) {
    test(`the original Atlas ${name} deep link redirects to its relocated identity`, async ({ page }) => {
      await page.goto(`/#/node/${encodeURIComponent(`file-packages/template-atlas/src/${name}`)}?source=bookmark`, { timeout: 60000 });
      await expect(page).toHaveURL(new RegExp(`file-src%2F${name.replace('.', '\\.')}\\?source=bookmark`), { timeout: 10000 });
      await expect(page.getByText(`File · packages/template-atlas/src/${name}`)).toBeVisible();
    });
  }

  test('browser back button works', async ({ page }) => {
    await page.goto('/#/node/readme', { timeout: 60000 });
    await page.waitForSelector('.kb-prose', { timeout: 10000 });
    await page.goto('/#/node/overview');
    await page.waitForSelector('.kb-prose', { timeout: 10000 });
    await page.goBack();
    await expect(page).toHaveURL(/readme/);
  });

  test('connection card navigates to target', async ({ page }) => {
    await page.goto('/#/node/readme', { timeout: 60000 });
    await page.evaluate(() => localStorage.setItem('kbe-hud-dock', 'left'));
    await page.reload({ timeout: 60000 });
    await page.waitForTimeout(5000);
    // Click a connection in the sidebar
    const connection = page.locator('a[href*="#/node/"]').filter({ has: page.locator('img') }).first();
    if (await connection.isVisible()) {
      await connection.click();
      await page.waitForTimeout(2000);
      await expect(page.locator('.kb-prose')).toBeVisible();
    }
  });

  test('unknown node shows not found', async ({ page }) => {
    await page.goto('/#/node/nonexistent-node-xyz', { timeout: 60000 });
    await page.waitForTimeout(3000);
    await expect(page.getByText(/not found/i)).toBeVisible();
  });
});
