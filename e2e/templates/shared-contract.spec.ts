import { expect, test } from '@playwright/test';

async function verifyTemplate(page: import('@playwright/test').Page, url: string, heading: string, summary: string) {
  await page.goto(url);
  await expect(page.getByRole('heading', { name: heading, exact: false }).first()).toBeVisible();
  await expect(page.getByText(summary, { exact: false }).first()).toBeVisible();

  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(widths.document).toBeLessThanOrEqual(widths.viewport);
}

test('Atlas exposes its public descriptor journey without overflow', async ({ page }) => {
  await verifyTemplate(
    page,
    'http://127.0.0.1:4175/',
    'Repository Atlas',
    'Scaffolded atlas presentation template consuming shared contracts only.',
  );
});

test('Brief exposes its public descriptor journey without overflow', async ({ page }) => {
  await verifyTemplate(
    page,
    'http://127.0.0.1:4174/',
    'Execution Briefing.',
    'A clear line from current work to the evidence behind it.',
  );
});

test('Field Guide exposes its public descriptor journey without overflow', async ({ page }) => {
  await verifyTemplate(
    page,
    'http://127.0.0.1:4176/',
    'Guided Field Guide',
    'Scaffolded field-guide presentation template consuming shared contracts only.',
  );
});
