import { test, expect } from '@playwright/test';

test.describe('reading width (#629)', () => {
  const widths = async (page: import('@playwright/test').Page) => {
    await page.goto('/#/node/readme');
    const prose = page.locator('.kb-reading-body .kb-prose').first();
    await expect(prose).toBeVisible();
    return {
      prose: (await prose.boundingBox())!.width,
      column: page.viewportSize()!.width,
    };
  };

  test('text fills a phone screen, less its padding', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await widths(page)).prose).toBeGreaterThan(340);
  });

  test('the column width setting applies once on a desktop', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { prose, column } = await widths(page);
    // 75% by default, less the padding of the column.
    expect(prose / column).toBeGreaterThan(0.7);
    expect(prose / column).toBeLessThanOrEqual(0.75);
  });
});

test.describe('structure for assistive technology (#630)', () => {
  test('the cards view has landmarks, section headings and links', async ({ page }) => {
    await page.goto('/#/overview');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Explorer controls' })).toBeVisible();

    const sections = main.locator('section');
    await expect(main.getByRole('heading', { level: 2 })).toHaveCount(await sections.count());

    const card = sections.first().getByRole('link').first();
    const href = await card.getAttribute('href');
    expect(href).toMatch(/^#\/node\//);
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${href}$`));
  });

  test('cards have no unnamed group role left', async ({ page }) => {
    await page.goto('/#/overview');
    await expect(page.getByRole('main').getByRole('link').first()).toBeVisible();
    await expect(page.getByRole('main').getByRole('group')).toHaveCount(0);
  });
});

test.describe('home page labels match what they open (#631)', () => {
  test('both views count the clusters that hold nodes', async ({ page }) => {
    await page.goto('/#/node/home');
    const chips = page.locator('a[href^="#/overview?cluster="]');
    await expect(chips.first()).toBeVisible();
    const count = await chips.count();
    const clusterStat = page.getByText('Clusters', { exact: true }).locator('..');
    await expect(clusterStat).toBeVisible();
    await expect(clusterStat.locator('div').first()).toHaveText(String(count));

    await page.goto('/#/overview');
    await expect(page.getByText(`· ${count} clusters`)).toBeVisible();
  });

  test('a cluster chip opens its own section, by keyboard too', async ({ page }) => {
    await page.goto('/#/node/home');
    const chip = page.locator('a[href^="#/overview?cluster="]').last();
    const name = (await chip.locator('span').nth(1).textContent())!;
    await chip.focus();
    await page.keyboard.press('Enter');
    const heading = page.getByRole('main').getByRole('heading', { level: 2, name, exact: true });
    await expect(heading).toBeInViewport();
    await expect(heading).toBeFocused();
  });

  test('a cluster chip clears a navigator docked at the top', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('kbe-hud-dock', 'top'));
    await page.goto('/#/node/home');
    // The first cluster has enough content after it to scroll to the very top.
    const chip = page.locator('a[href^="#/overview?cluster="]').first();
    const name = (await chip.locator('span').nth(1).textContent())!;
    await chip.click();
    const heading = page.getByRole('main').getByRole('heading', { level: 2, name, exact: true });
    await expect(heading).toBeFocused();
    const uncovered = await heading.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.left + 5, box.top + box.height / 2));
    });
    expect(uncovered).toBe(true);
  });
});
