import type { Page } from '@playwright/test';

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
  return {
    async open(fixture) {
      await page.goto('http://127.0.0.1:4175/');
      await page.getByRole('button', { name: 'Explore the Graph' }).waitFor();
      void fixture;
    },
    async waitReady() {
      await page.getByRole('button', { name: 'Explore the Graph' }).waitFor();
      await page.getByRole('button', { name: 'Browse All Nodes' }).waitFor();
    },
    async search(term) {
      await page.keyboard.press('/');
      const input = page.getByRole('searchbox').first();
      await input.fill(term);
      return page.locator('[role="option"], [role="listbox"] [role=\"option\"]')
        .allTextContents();
    },
    async openNode(_id) {
      const heading = page.getByRole('heading', { level: 1 }).first();
      await heading.waitFor();
      return heading.innerText();
    },
    async navigateRelated() {
      return page.getByRole('heading', { level: 1 }).first().innerText();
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
      const card = page.getByRole('button', { name: new RegExp(id, 'i') }).first();
      await card.click();
      return page.locator('.evidence-panel h2').innerText();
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
