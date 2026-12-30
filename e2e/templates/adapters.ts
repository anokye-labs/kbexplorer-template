import { expect, type Page } from '@playwright/test';

export interface SharedTemplateFixture {
  query: string;
  nodeTitle: string;
  relatedNodeTitle: string;
}

export interface TemplateBrowserAdapter {
  open(fixture: SharedTemplateFixture): Promise<void>;
  waitReady(): Promise<void>;
  search(term: string): Promise<string[]>;
  openNode(id: string): Promise<string>;
  navigateRelated(): Promise<string>;
  showsErrorState(): Promise<boolean>;
}

export function createAtlasAdapter(page: Page): TemplateBrowserAdapter {
  async function nodeTitle(id: string) {
    const node = await page.evaluate(nodeId =>
      (window as unknown as { __kbeGraph: { graph: { nodes: { id: string; title: string }[] } } })
        .__kbeGraph.graph.nodes.find(candidate => candidate.id === nodeId), id);
    if (!node) throw new Error(`Unknown Atlas node: ${id}`);
    return node.title;
  }

  async function waitForNode(id: string) {
    const title = await nodeTitle(id);
    const reader = page.locator('.kb-reading-body').locator('..');
    await expect(reader.getByText(title, { exact: true }).first()).toBeVisible();
    return title;
  }

  return {
    async open(fixture) {
      await page.goto('http://127.0.0.1:4175/');
      void fixture;
    },
    async waitReady() {
      await page.waitForFunction(() =>
        Boolean((window as unknown as { __kbeGraph?: { stats?: { nodes?: number } } })
          .__kbeGraph?.stats?.nodes),
        undefined,
        { timeout: 30000 },
      );
    },
    async search(term) {
      await page.keyboard.press('/');
      const input = page.getByRole('combobox', { name: 'Search knowledge base' });
      await input.fill(term);
      return page.getByRole('option').allTextContents();
    },
    async openNode(id) {
      await nodeTitle(id);
      if (await page.getByRole('dialog', { name: 'Search nodes' }).isVisible()) {
        await page.keyboard.press('Escape');
      }
      await page.evaluate(nodeId => { window.location.hash = `/node/${encodeURIComponent(nodeId)}`; }, id);
      return waitForNode(id);
    },
    async navigateRelated() {
      const currentId = await page.evaluate(() => decodeURIComponent(window.location.hash.split('/node/')[1]?.split('?')[0] ?? ''));
      const related = await page.evaluate(nodeId =>
        (window as unknown as { __kbeGraph: { graph: { related: Record<string, string[]> } } })
          .__kbeGraph.graph.related[nodeId] ?? [], currentId);
      if (!related.length) throw new Error(`No related nodes for Atlas node: ${currentId}`);
      const expand = page.getByTitle('Expand', { exact: true });
      if (await expand.isVisible()) await expand.click();
      for (const id of related) {
        const target = page.locator(`a[href="#/node/${encodeURIComponent(id)}"]:visible`).first();
        if (await target.count()) {
          await target.click();
          return waitForNode(id);
        }
      }
      throw new Error(`No visible related node link for Atlas node: ${currentId}`);
    },
    async showsErrorState() {
      return page.getByText(/could not be loaded|error/i).count().then(count => count > 0);
    },
  };
}

export function createBriefAdapter(page: Page): TemplateBrowserAdapter {
  return {
    async open(fixture) {
      await page.goto('http://127.0.0.1:4174/');
      await page.getByRole('heading', { name: 'Execution Briefing', exact: false }).first().waitFor();
      void fixture;
    },
    async waitReady() {
      await page.getByRole('heading', { name: 'Execution Briefing', exact: false }).first().waitFor();
    },
    async search(term) {
      const input = page.getByRole('searchbox', { name: 'Search signals and evidence' });
      await input.fill(term);
      return page.locator('.signal-title').allTextContents();
    },
    async openNode(id) {
      const card = page.getByTestId(`signal-${id}`);
      const title = await card.locator('.signal-title').innerText();
      await card.click();
      const heading = page.locator('.evidence-panel h2');
      await expect(heading).toHaveText(title);
      return heading.innerText();
    },
    async navigateRelated() {
      const connection = page.locator('.connection-button').first();
      await connection.click();
      return page.locator('.evidence-panel h2').innerText();
    },
    async showsErrorState() {
      return page.getByRole('alert').count().then(count => count > 0);
    },
  };
}

export function createFieldGuideAdapter(page: Page): TemplateBrowserAdapter {
  return {
    async open(fixture) {
      await page.goto('http://127.0.0.1:4176/');
      await page.getByRole('heading', { name: 'Guided Field Guide', exact: false }).first().waitFor();
      void fixture;
    },
    async waitReady() {
      await page.getByRole('heading', { name: 'Guided Field Guide', exact: false }).first().waitFor();
    },
    async search(_term) {
      throw new Error('Field Guide search is not merged until #622');
    },
    async openNode(_id) {
      throw new Error('Field Guide node navigation is not merged until #622');
    },
    async navigateRelated() {
      throw new Error('Field Guide related navigation is not merged until #622');
    },
    async showsErrorState() {
      return page.getByRole('alert').count().then(count => count > 0);
    },
  };
}
