import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { createBridge } from '../.github/extensions/kbx-canvas-foundation/src/http-server.mjs';
import { createFoundationState } from '../.github/extensions/kbx-canvas-foundation/src/contracts.mjs';
import { createSampleVariant } from '../tests/fixtures/canvas-variant/variant.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('independent variant renders and receives durable live updates in both panels', async ({ browser }) => {
  const workspacePath = mkdtempSync(join(tmpdir(), 'canvas-variant-browser-'));
  const session = { sessionId: 'session', workspacePath };
  const variant = await createSampleVariant();
  const context = await browser.newContext();
  try {
    const input = {
      artifactId: 'graph',
      metadata: { sample: { version: 1, edges: [{ from: 'first', to: 'second', url: 'javascript:alert(1)' }] } },
    };
    const first = await variant.provider.open({ session, instanceId: 'one', input });
    const second = await variant.provider.open({ session, instanceId: 'two', input });
    const pageOne = await context.newPage();
    const pageTwo = await context.newPage();
    await Promise.all([pageOne.goto(first.url), pageTwo.goto(second.url)]);
    for (const page of [pageOne, pageTwo]) {
      await expect(page.getByText('first -> second')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Relationship link' })).toHaveAttribute('aria-disabled', 'true');
    }
    const result = await variant.provider.actions.find(action => action.name === 'set_state').handler({
      instanceId: 'one',
      input: { metadata: { sample: { version: 1, edges: [{ from: 'second', to: 'third', url: 'https://example.com' }] } } },
    });
    expect(result.ok).toBe(true);
    for (const page of [pageOne, pageTwo]) {
      await expect(page.getByText('second -> third')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Relationship link' })).toHaveAttribute('href', 'https://example.com');
    }
    await pageTwo.reload();
    await expect(pageTwo.getByText('second -> third')).toBeVisible();
  } finally {
    await context.close();
    await variant.close();
    rmSync(workspacePath, { recursive: true, force: true });
  }
});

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

test('host theme tokens update the canvas while preserving palette fallback', async ({ page }) => {
  const stateStore = new Map();
  const bridge = await createBridge({ stateStore });
  stateStore.set('theme-tokens', createFoundationState({
    artifactId: 'theme-tokens',
    theme: 'dark',
    links: [{ id: 'docs', label: 'Host theme link', href: 'https://example.com' }],
  }));
  try {
    await page.route('**/canvas/theme-tokens?*', async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace('<head>', `<head><style id="host-theme">:root {
        color-scheme: light;
        --background-color-default: #f6f8fa;
        --text-color-default: #1f2328;
        --text-color-muted: #59636e;
        --border-color-default: #d1d9e0;
        --color-focus-outline: #663399;
        --outline-color-focus-default: #ff0000;
        --text-color-accent: #ff0000;
        --font-sans: monospace;
      }</style>`);
      await route.fulfill({ response, body });
    });
    await page.goto(`http://127.0.0.1:${bridge.port}/canvas/theme-tokens?artifactId=theme-tokens&capability=${bridge.capability}`);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 248, 250)');
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(31, 35, 40)');
    await expect(page.locator('body')).toHaveCSS('font-family', 'monospace');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await expect(page.locator('.card').first()).toHaveCSS('background-color', 'rgb(246, 248, 250)');
    await expect(page.getByRole('link', { name: 'Host theme link' })).toHaveCSS('color', 'rgb(31, 35, 40)');
    await expect(page.getByRole('button', { name: 'Add sample item' })).toHaveCSS('background-color', 'rgb(246, 248, 250)');
    await expect(page.getByRole('button', { name: 'Toggle theme' })).toBeDisabled();
    await expect(page.getByText('Theme follows the host.')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Host theme link' })).toBeFocused();
    await expect(page.getByRole('link', { name: 'Host theme link' })).toHaveCSS('outline-color', 'rgb(102, 51, 153)');

    await page.evaluate(() => {
      const style = document.getElementById('host-theme');
      if (!style) throw new Error('Host stylesheet is missing');
      style.textContent = ':root { --background-color-default: #ffffff; --text-color-default: #111111; }';
    });
    await expect(page.getByRole('link', { name: 'Host theme link' })).toHaveCSS('color', 'rgb(17, 17, 17)');
    await expect(page.getByRole('link', { name: 'Host theme link' })).toHaveCSS('text-decoration-line', 'underline');
    await expect(page.getByText('Theme follows the host.')).toHaveCSS('color', 'rgb(17, 17, 17)');
    const hostLink = page.getByRole('link', { name: 'Host theme link' });
    await expect(hostLink).toBeFocused();
    await expect(hostLink).toHaveCSS('outline-color', 'rgb(17, 17, 17)');
    const contrast = await page.evaluate(() => {
      const link = document.querySelector('#links a')!;
      const notice = document.getElementById('themeNotice')!;
      const luminance = (color: string) => {
        const channels = color.match(/\d+/g)!.slice(0, 3).map(Number).map(value => {
          const s = value / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
      };
      const ratio = (foreground: string, background: string) => {
        const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
        return (values[0] + 0.05) / (values[1] + 0.05);
      };
      const linkStyle = getComputedStyle(link);
      const linkBackground = getComputedStyle(link.closest('.link')!).backgroundColor;
      const noticeBackground = getComputedStyle(notice.closest('.card')!).backgroundColor;
      return {
        link: ratio(linkStyle.color, linkBackground),
        focus: ratio(linkStyle.outlineColor, linkBackground),
        notice: ratio(getComputedStyle(notice).color, noticeBackground),
      };
    });
    expect(contrast.link).toBeGreaterThanOrEqual(4.5);
    expect(contrast.focus).toBeGreaterThanOrEqual(3);
    expect(contrast.notice).toBeGreaterThanOrEqual(4.5);

    await page.evaluate(() => {
      const style = document.getElementById('host-theme');
      if (!style) throw new Error('Host stylesheet is missing');
      style.textContent = ':root { --background-color-default: #0d1117; --text-color-default: #f0f6fc; }';
    });
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(13, 17, 23)');
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(240, 246, 252)');

    await page.locator('#host-theme').evaluate(element => element.remove());
    const toggle = page.getByRole('button', { name: 'Toggle theme' });
    await expect(toggle).toBeEnabled();
    await expect(page.getByText('Theme follows the host.')).toBeHidden();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(11, 13, 18)');
    await toggle.click();
    await expect(page.locator('body')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(243, 246, 251)');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.textContent = '@media (prefers-color-scheme: dark) { :root { --background-color-default: #0d1117; --text-color-default: #f0f6fc; } }';
      document.head.append(style);
    });
    await expect(toggle).toBeEnabled();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(toggle).toBeDisabled();
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(toggle).toBeEnabled();

    await page.evaluate(() => {
      document.body.style.setProperty('--background-color-default', '#ffffff');
    });
    await expect(toggle).toBeEnabled();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(243, 246, 251)');
    await page.evaluate(() => {
      document.body.style.setProperty('--text-color-default', '#111111');
      document.body.style.setProperty('--color-focus-outline', '#663399');
    });
    await expect(toggle).toBeDisabled();
    await expect(page.getByText('Theme follows the host.')).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await page.getByRole('button', { name: 'Add sample item' }).focus();
    await page.keyboard.press('Tab');
    await expect(hostLink).toBeFocused();
    await expect(hostLink).toHaveCSS('outline-color', 'rgb(102, 51, 153)');
    await page.evaluate(() => {
      document.body.style.setProperty('--color-focus-outline', '#008000');
    });
    await expect(hostLink).toHaveCSS('outline-color', 'rgb(0, 128, 0)');
    await page.evaluate(() => {
      document.body.style.removeProperty('--text-color-default');
    });
    await expect(toggle).toBeEnabled();
    await expect(page.getByText('Theme follows the host.')).toBeHidden();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(243, 246, 251)');
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--text-color-default', '#111111');
    });
    await expect(toggle).toBeDisabled();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');

    await page.evaluate(() => {
      document.body.removeAttribute('style');
      document.documentElement.removeAttribute('style');
      const style = document.createElement('style');
      style.id = 'host-attributes';
      style.textContent = `
        html[data-color-mode="light"] { --background-color-default: #ffffff; }
        body[data-theme-tone="light"] { --text-color-default: #111111; --color-focus-outline: #663399; }
      `;
      document.head.append(style);
    });
    await expect(toggle).toBeEnabled();
    await page.locator('html').evaluate(element => element.setAttribute('data-color-mode', 'light'));
    await expect(toggle).toBeEnabled();
    await page.locator('body').evaluate(element => element.setAttribute('data-theme-tone', 'light'));
    await expect(toggle).toBeDisabled();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(hostLink).toHaveCSS('outline-color', 'rgb(102, 51, 153)');
    await page.locator('body').evaluate(element => element.removeAttribute('data-theme-tone'));
    await expect(toggle).toBeEnabled();

    await page.evaluate(() => {
      document.getElementById('host-attributes')?.remove();
      const style = document.createElement('style');
      style.id = 'host-cssom';
      document.head.append(style);
    });
    await expect(toggle).toBeEnabled();
    await page.evaluate(() => {
      const style = document.getElementById('host-cssom') as HTMLStyleElement;
      style.sheet!.insertRule('body { --background-color-default: #ffffff; --text-color-default: #111111; }');
    });
    await expect(toggle).toBeDisabled();
    await page.evaluate(() => {
      const style = document.getElementById('host-cssom') as HTMLStyleElement;
      style.sheet!.disabled = true;
    });
    await expect(toggle).toBeEnabled();
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(243, 246, 251)');
  } finally {
    await bridge.close();
  }
});

test('keyboard alone reaches and activates foundation controls', async ({ page }) => {
  const stateStore = new Map();
  const bridge = await createBridge({ stateStore });
  stateStore.set('keyboard', createFoundationState({
    artifactId: 'keyboard',
    links: [{ id: 'docs', label: 'Keyboard link', href: 'https://example.com/docs' }],
  }));
  try {
    await page.goto(`http://127.0.0.1:${bridge.port}/canvas/keyboard?artifactId=keyboard&capability=${bridge.capability}`);
    await expect(page.getByRole('link', { name: 'Keyboard link' })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Toggle theme' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('body')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Toggle theme' })).toBeEnabled();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Add sample item' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.getByText('Follow-up action')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Open' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Keyboard link' })).toBeFocused();
  } finally {
    await bridge.close();
  }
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
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--background-color-default', '#fff');
      document.documentElement.style.setProperty('--text-color-default', '#111');
    });
    await expect(page.getByText('Theme follows the host.')).toBeVisible();
    const savedResponse = page.waitForResponse(response =>
      response.url().endsWith('/api/canvas/theme-demo') && response.request().method() === 'POST');
    release();
    await savedResponse;
    await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource')
      .filter(entry => entry.name.endsWith('/api/canvas/theme-demo') && (entry as PerformanceResourceTiming).responseEnd > 0).length)).toBeGreaterThanOrEqual(2);
    await expect(page.locator('body')).toHaveAttribute('data-theme', 'light');
    await expect(toggle).toBeDisabled();
    await page.evaluate(() => {
      document.documentElement.style.removeProperty('--background-color-default');
      document.documentElement.style.removeProperty('--text-color-default');
    });
    await expect(toggle).toBeEnabled();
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
