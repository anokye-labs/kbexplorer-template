import { expect, test } from '@playwright/test';

const templates = [
  {
    name: 'Atlas',
    url: 'http://127.0.0.1:4175/',
    heading: 'Repository Atlas',
    summary: 'Scaffolded atlas presentation template consuming shared contracts only.',
  },
  {
    name: 'Brief',
    url: 'http://127.0.0.1:4174/',
    heading: 'Execution Briefing.',
    summary: 'A clear line from current work to the evidence behind it.',
  },
  {
    name: 'Field Guide',
    url: 'http://127.0.0.1:4176/',
    heading: 'Guided Field Guide',
    summary: 'Scaffolded field-guide presentation template consuming shared contracts only.',
  },
] as const;

test('all available templates expose their public descriptor journey without overflow', async ({ page }) => {
  for (const template of templates) {
    await test.step(template.name, async () => {
      await page.goto(template.url);
      await expect(page.getByRole('heading', { name: template.heading, exact: false }).first()).toBeVisible();
      await expect(page.getByText(template.summary, { exact: false }).first()).toBeVisible();

      const widths = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        viewport: document.documentElement.clientWidth,
      }));
      expect(widths.document).toBeLessThanOrEqual(widths.viewport);
    });
  }
});
