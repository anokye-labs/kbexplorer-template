import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { createBridge } from '../.github/extensions/kbx-canvas-foundation/src/http-server.mjs';
import { createFoundationState } from '../.github/extensions/kbx-canvas-foundation/src/contracts.mjs';

test('a cross-origin browser form cannot mutate canvas state', async ({ page }) => {
  const stateStore = new Map();
  const original = createFoundationState({ artifactId: 'attack-demo', title: 'Unchanged' });
  stateStore.set('attack-demo', original);
  const bridge = await createBridge({ stateStore });
  const attacker = createServer((_req, res) => res.end('<!doctype html><title>Other origin</title>'));
  await new Promise<void>(resolve => attacker.listen(0, '127.0.0.1', resolve));
  const address = attacker.address();
  if (!address || typeof address === 'string') throw new Error('Attacker test server did not start');
  try {
    await page.goto(`http://127.0.0.1:${address.port}`);
    const url = `http://127.0.0.1:${bridge.port}/api/canvas/attack-demo`;
    const responsePromise = page.waitForResponse(response => response.url() === url && response.request().method() === 'POST');
    await page.evaluate((target) => {
      const frame = document.createElement('iframe');
      frame.name = 'target';
      document.body.append(frame);
      const form = document.createElement('form');
      form.method = 'POST';
      form.enctype = 'text/plain';
      form.action = target;
      form.target = frame.name;
      const input = document.createElement('input');
      input.name = '{"action":"set_state","payload":{"title":"Changed"}}';
      form.append(input);
      document.body.append(form);
      form.submit();
    }, url);
    expect((await responsePromise).status()).toBe(403);
    expect(stateStore.get('attack-demo')).toEqual(original);
  } finally {
    await bridge.close();
    await new Promise<void>((resolve, reject) => attacker.close(error => error ? reject(error) : resolve()));
  }
});

test('generic canvas shell renders and toggles theme', async ({ page }) => {
  const stateStore = new Map();
  const bridge = await createBridge({ stateStore, providerId: 'kbx-canvas-foundation' });

  stateStore.set('ui-demo', createFoundationState({
    artifactId: 'ui-demo',
    title: 'UI demo canvas',
    theme: 'dark',
    items: [{ id: 'item-1', title: 'Issue DAG placeholder', status: 'active', description: 'Hooks into the future DAG variant.' }],
    links: [{ id: 'li-1', label: 'Template 4 variant', href: 'https://example.com/template-4' }],
  }));

  await page.goto(`http://127.0.0.1:${bridge.port}/canvas/ui-demo?artifactId=ui-demo&capability=${bridge.capability}`);
  await expect(page.getByRole('heading', { name: 'UI demo canvas' })).toBeVisible();
  const darkBackground = await page.locator('body').evaluate(
    element => getComputedStyle(element).getPropertyValue('--bg').trim(),
  );
  await page.getByRole('button', { name: 'Toggle theme' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'light');
  const lightBackground = await page.locator('body').evaluate(
    element => getComputedStyle(element).getPropertyValue('--bg').trim(),
  );
  expect(lightBackground).not.toBe(darkBackground);

  await page.getByRole('button', { name: 'Add sample item' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Follow-up action')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Follow-up action')).toHaveCount(1);

  await page.setViewportSize({ width: 360, height: 640 });
  const horizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(horizontalOverflow).toBe(false);

  await bridge.close();
});

test('renders status transitions and applies live state updates', async ({ page }) => {
  const stateStore = new Map();
  const bridge = await createBridge({ stateStore, providerId: 'kbx-canvas-foundation' });
  const initialState = createFoundationState({
    artifactId: 'status-demo',
    title: 'Status demo canvas',
    status: 'empty',
    message: 'No entries yet.',
  });
  stateStore.set('status-demo', initialState);

  await page.goto(`http://127.0.0.1:${bridge.port}/canvas/status-demo?artifactId=status-demo&capability=${bridge.capability}`);
  await expect(page.getByRole('status').filter({ hasText: 'No entries yet.' })).toBeVisible();

  bridge.publishState('status-demo', {
    ...initialState,
    status: 'loading',
    message: 'Refreshing entries.',
  });
  await expect(page.getByRole('status').filter({ hasText: 'Refreshing entries.' })).toBeVisible();

  bridge.publishState('status-demo', {
    ...initialState,
    status: 'error',
    message: 'Entries could not be refreshed.',
  });
  await expect(page.getByRole('alert')).toHaveText('Entries could not be refreshed.');

  bridge.publishState('status-demo', {
    ...initialState,
    title: 'Updated status canvas',
    status: 'ready',
    items: [{ id: 'live-item', title: 'Live update received', status: 'active' }],
  });
  await expect(page.getByText('Live update received')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Updated status canvas' })).toBeVisible();

  await bridge.close();
});

test('a delayed initial snapshot cannot overwrite a newer live update', async ({ page }) => {
  const stateStore = new Map();
  const bridge = await createBridge({ stateStore });
  const initialState = createFoundationState({
    artifactId: 'race-demo',
    items: [{ id: 'old', title: 'Old snapshot' }],
  });
  stateStore.set('race-demo', initialState);
  let releaseSnapshot!: () => void;
  const snapshotReleased = new Promise<void>(resolve => { releaseSnapshot = resolve; });
  let snapshotRequested!: () => void;
  const snapshotStarted = new Promise<void>(resolve => { snapshotRequested = resolve; });
  await page.route('**/api/canvas/race-demo', async route => {
    snapshotRequested();
    await snapshotReleased;
    await route.fulfill({ json: initialState });
  });

  await page.goto(`http://127.0.0.1:${bridge.port}/canvas/race-demo?artifactId=race-demo&capability=${bridge.capability}`, { waitUntil: 'domcontentloaded' });
  await snapshotStarted;
  const updatedState = {
    ...initialState,
    items: [{ id: 'new', title: 'New live snapshot', status: 'active' }],
  };
  stateStore.set('race-demo', updatedState);
  bridge.publishState('race-demo', updatedState);
  await expect(page.getByText('New live snapshot')).toBeVisible();
  releaseSnapshot();
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource')
    .some(entry => entry.name.endsWith('/api/canvas/race-demo')))).toBe(true);
  await expect(page.getByText('New live snapshot')).toBeVisible();
  await expect(page.getByText('Old snapshot')).toHaveCount(0);
  await bridge.close();
});
