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

  let releaseStream!: () => void;
  const streamReleased = new Promise<void>(resolve => { releaseStream = resolve; });
  let streamRequested!: () => void;
  const streamStarted = new Promise<void>(resolve => { streamRequested = resolve; });
  await page.route('**/api/canvas/status-demo/events?*', async route => {
    streamRequested();
    await streamReleased;
    await route.continue();
  });
  try {
    await page.goto(`http://127.0.0.1:${bridge.port}/canvas/status-demo?artifactId=status-demo&capability=${bridge.capability}`);
    await expect(page.getByRole('status').filter({ hasText: 'No entries yet.' })).toBeVisible();
    await streamStarted;
    releaseStream();
    await page.waitForFunction(() =>
      (window as Window & { __kbxCanvasEventSource?: EventSource }).__kbxCanvasEventSource?.readyState === EventSource.OPEN);

    bridge.publishState('status-demo', {
      ...initialState,
      revision: 1,
      status: 'loading',
      message: 'Refreshing entries.',
    });
    await expect(page.getByRole('status').filter({ hasText: 'Refreshing entries.' })).toBeVisible();
    expect(await page.locator('#loading').evaluate(element => element.closest('[aria-busy="true"]'))).toBeNull();

    bridge.publishState('status-demo', {
      ...initialState,
      revision: 2,
      status: 'error',
      message: 'Entries could not be refreshed.',
    });
    await expect(page.getByRole('alert')).toHaveText('Entries could not be refreshed.');

    bridge.publishState('status-demo', {
      ...initialState,
      revision: 3,
      title: 'Updated status canvas',
      status: 'ready',
      message: 'Changes saved',
      items: [{ id: 'live-item', title: 'Live update received', status: 'active' }],
    });
    await expect(page.getByText('Live update received')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Updated status canvas' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Changes saved' })).toBeVisible();
  } finally {
    releaseStream();
    await bridge.close();
  }
});

test('adding the first item clears the empty status across reload', async ({ page }) => {
  const stateStore = new Map();
  const bridge = await createBridge({ stateStore });
  stateStore.set('empty-demo', createFoundationState({
    artifactId: 'empty-demo', status: 'empty', message: 'No entries yet.',
  }));
  try {
    await page.goto(`http://127.0.0.1:${bridge.port}/canvas/empty-demo?artifactId=empty-demo&capability=${bridge.capability}`);
    await expect(page.locator('#empty')).toHaveText('No entries yet.');
    await expect(page.locator('#empty')).toBeVisible();
    await page.getByRole('button', { name: 'Add sample item' }).click();
    await expect(page.getByText('Follow-up action')).toBeVisible();
    await expect(page.locator('#empty')).toBeHidden();
    await expect(page.locator('#stateBadge')).toHaveText('ready');
    await page.reload();
    await expect(page.getByText('Follow-up action')).toBeVisible();
    await expect(page.locator('#empty')).toBeHidden();
    expect(stateStore.get('empty-demo').status).toBe('ready');
  } finally {
    await bridge.close();
  }
});

test('serializes theme toggles while a save is pending', async ({ page }) => {
  const stateStore = new Map();
  const bridge = await createBridge({ stateStore });
  stateStore.set('theme-demo', createFoundationState({ artifactId: 'theme-demo', theme: 'dark' }));
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  let requested!: () => void;
  const started = new Promise<void>(resolve => { requested = resolve; });
  let posts = 0;
  try {
    await page.route('**/api/canvas/theme-demo', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      posts += 1;
      if (posts === 1) {
        const response = await route.fetch();
        requested();
        await delayed;
        return route.fulfill({ response });
      }
      return route.continue();
    });
    await page.goto(`http://127.0.0.1:${bridge.port}/canvas/theme-demo?artifactId=theme-demo&capability=${bridge.capability}`);
    const toggle = page.getByRole('button', { name: 'Toggle theme' });
    await toggle.click();
    await started;
    await expect(toggle).toBeDisabled();
    await toggle.evaluate(element => (element as HTMLButtonElement).click());
    expect(posts).toBe(1);
    release();
    await expect(toggle).toBeEnabled();
    await expect(page.locator('body')).toHaveAttribute('data-theme', 'light');
    await toggle.click();
    await expect(page.locator('body')).toHaveAttribute('data-theme', 'sepia');
    expect(stateStore.get('theme-demo').theme).toBe('sepia');
  } finally {
    release();
    await bridge.close();
  }
});

test('older GET and POST snapshots cannot overwrite newer action responses without SSE', async ({ page }) => {
  const stateStore = new Map();
  const bridge = await createBridge({ stateStore });
  const initial = createFoundationState({ artifactId: 'offline-demo', items: [{ id: 'initial', title: 'Initial' }] });
  stateStore.set('offline-demo', initial);
  let releaseGet!: () => void;
  let releasePost!: () => void;
  const delayedGet = new Promise<void>(resolve => { releaseGet = resolve; });
  const delayedPost = new Promise<void>(resolve => { releasePost = resolve; });
  let getRequested!: () => void;
  let postRequested!: () => void;
  const getStarted = new Promise<void>(resolve => { getRequested = resolve; });
  const postStarted = new Promise<void>(resolve => { postRequested = resolve; });
  let posts = 0;
  try {
    await page.route('**/api/canvas/offline-demo/events?*', route => route.abort());
    await page.route('**/api/canvas/offline-demo', async route => {
      if (route.request().method() === 'GET') {
        getRequested();
        await delayedGet;
        return route.fulfill({ json: initial });
      }
      posts += 1;
      if (posts === 1) {
        const response = await route.fetch();
        postRequested();
        await delayedPost;
        return route.fulfill({ response });
      }
      return route.continue();
    });
    await page.goto(`http://127.0.0.1:${bridge.port}/canvas/offline-demo?artifactId=offline-demo&capability=${bridge.capability}`, { waitUntil: 'domcontentloaded' });
    await getStarted;
    await page.getByRole('button', { name: 'Add sample item' }).click();
    await postStarted;
    await page.getByRole('button', { name: 'Add sample item' }).click();
    await expect(page.getByText('Follow-up action')).toHaveCount(2);
    releasePost();
    releaseGet();
    await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource')
      .filter(entry => entry.name.endsWith('/api/canvas/offline-demo')).length)).toBeGreaterThanOrEqual(3);
    await expect(page.getByText('Follow-up action')).toHaveCount(2);
  } finally {
    releasePost();
    releaseGet();
    await bridge.close();
  }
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
    revision: 1,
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
