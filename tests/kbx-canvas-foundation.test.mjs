import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';

import {
  applyAction,
  createFoundationState,
  getActionInputSchema,
  resolveActionRequest,
  validateAgainstSchema,
} from '../.github/extensions/kbx-canvas-foundation/src/contracts.mjs';
import { createBridge } from '../.github/extensions/kbx-canvas-foundation/src/http-server.mjs';
import { createCanvasProvider } from '../.github/extensions/kbx-canvas-foundation/src/provider.mjs';
import { renderCanvasDocument } from '../.github/extensions/kbx-canvas-foundation/src/renderer.mjs';
import { createPersistentStore } from '../.github/extensions/kbx-canvas-foundation/src/store.mjs';

describe('kbx canvas foundation', () => {
  it('normalizes an artifact ID and default theme', () => {
    const state = createFoundationState({
      artifactId: 'Issue DAG#1',
      title: 'Issue DAG preview',
      theme: 'WARM',
      status: 'error',
      message: 'A readable failure.',
    });

    expect(state.artifactId).toBe('Issue-DAG#1');
    expect(state.theme).toBe('dark');
    expect(state.status).toBe('error');
    expect(state.message).toBe('A readable failure.');
    expect(state.version).toBe(2);
  });

  it('enforces required schema properties before validating present keys', () => {
    const result = validateAgainstSchema({ type: 'object', required: ['action'] }, {});
    expect(result.valid).toBe(false);
    expect(result.errors.some((error) => String(error).includes("Missing required property 'action'"))).toBe(true);
  });

  it('clears a state message when changing status without a replacement message', () => {
    const errorState = createFoundationState({
      artifactId: 'message-state',
      status: 'error',
      message: 'Could not load.',
    });

    const readyState = applyAction(errorState, 'set_state', { status: 'ready' });
    expect(readyState.status).toBe('ready');
    expect(readyState.message).toBe('');
  });

  it('merges set_state but replaces omitted fields and metadata with replace_state', async () => {
    const stateStore = new Map();
    const provider = createCanvasProvider({ bridge: { port: 3000 }, stateStore });
    await provider.open({ instanceId: 'one', input: {
      artifactId: 'replace', title: 'Original', theme: 'light',
      items: [{ id: 'one', title: 'One' }], metadata: { old: 1, keep: 2 },
    } });
    const merge = provider.actions.find(action => action.name === 'set_state');
    expect(merge.description).toMatch(/merge/i);
    const merged = await merge.handler({ instanceId: 'one', input: { metadata: { keep: 3 } } });
    expect(merged.state).toMatchObject({ title: 'Original', theme: 'light', metadata: { old: 1, keep: 3 } });
    expect(merged.state.items).toHaveLength(1);
    const replace = provider.actions.find(action => action.name === 'replace_state');
    const replaced = await replace.handler({ instanceId: 'one', input: { metadata: { keep: 4 } } });
    expect(replaced.state).toMatchObject({
      artifactId: 'replace', title: 'KBX Canvas', theme: 'dark', items: [],
      links: [], metadata: { keep: 4 }, revision: 2,
    });
  });

  it('preserves duplicate generic item identities without affecting separate artifacts', async () => {
    const stateStore = new Map();
    const provider = createCanvasProvider({ bridge: { port: 3000 }, stateStore });
    await provider.open({ instanceId: 'one', input: { artifactId: 'one', items: [{ id: 'same', title: 'One' }] } });
    await provider.open({ instanceId: 'two', input: { artifactId: 'two', items: [{ id: 'same', title: 'Other' }] } });
    const result = await provider.invoke({ artifactId: 'one', action: 'append_item', payload: { id: ' same ', title: 'Two' } });
    expect(result.state.items.map(item => item.id)).toEqual(['same', 'same']);
    expect(stateStore.get('two').items).toHaveLength(1);
  });

  it('rejects malformed payloads for action schemas', () => {
    const result = validateAgainstSchema(getActionInputSchema('set_theme'), { theme: 'neon' });
    expect(result.valid).toBe(false);
    expect(result.errors.some((error) => String(error).includes('theme'))).toBe(true);
  });

  it('appends items without mutating the prior state object', () => {
    const initial = createFoundationState({
      artifactId: 'artifact-1',
      title: 'Initial canvas',
      items: [{ id: 'x', title: 'x', status: 'active' }],
    });

    const updated = applyAction(initial, 'append_item', { title: 'y', status: 'done' });

    expect(initial.items).toHaveLength(1);
    expect(updated.items).toHaveLength(2);
    expect(updated.items[1].title).toBe('y');
  });

  it('moves an empty artifact to ready when its first item is appended', () => {
    const initial = createFoundationState({ artifactId: 'empty', status: 'empty', message: 'No entries yet.' });
    const updated = applyAction(initial, 'append_item', { title: 'First item' });
    expect(updated.status).toBe('ready');
    expect(updated.message).toBe('');
    expect(updated.items).toHaveLength(1);
  });

  it('advances revisions for every mutation and rejects unsafe revision values', () => {
    let state = createFoundationState({ artifactId: 'revision' });
    for (const [action, payload] of [
      ['append_item', { title: 'Item' }],
      ['set_theme', { theme: 'light' }],
      ['append_link', { href: 'https://example.com' }],
      ['set_state', { title: 'Updated' }],
    ]) {
      const previousRevision = state.revision;
      state = applyAction(state, action, payload);
      expect(state.revision).toBe(previousRevision + 1);
    }
    expect(() => applyAction({ ...state, revision: Number.MAX_SAFE_INTEGER }, 'set_theme', { theme: 'dark' }))
      .toThrow('revision');
  });

  it('prefers request artifact IDs before falling back to the default durable state', async () => {
    const stateStore = new Map();
    const provider = createCanvasProvider({
      bridge: { port: 3000, publishState: () => {} },
      stateStore,
    });

    await provider.open({
      instanceId: 'panel-a',
      input: {
        artifactId: 'artifact-1',
        title: 'Persistent canvas',
        theme: 'light',
        items: [{ id: 'stable-item', title: 'Original item' }],
      },
    });

    const reopened = await provider.open({
      instanceId: 'panel-b',
      input: {
        artifactId: 'artifact-1',
        title: 'Unrelated title',
        theme: 'dark',
        items: [{ id: 'stable-item', title: 'Original item' }],
      },
    });

    expect(reopened.title).toBe('Persistent canvas');
    expect(stateStore.get('artifact-1').title).toBe('Persistent canvas');
    expect(stateStore.get('artifact-1').items).toEqual([
      expect.objectContaining({ id: 'stable-item', title: 'Original item' }),
    ]);

    const custom = await provider.open({
      instanceId: 'panel-c',
      artifactId: 'custom-artifact',
      input: { artifactId: 'artifact-2', title: 'Custom instance' },
    });

    expect(custom.url).toContain(encodeURIComponent('custom-artifact'));
  });

  it('keeps durable artifact state stable across instanceId changes and close is detach-only', async () => {
    const stateStore = new Map();
    const provider = createCanvasProvider({
      bridge: { port: 3000, publishState: () => {} },
      stateStore,
    });

    await provider.open({
      instanceId: 'panel-a',
      input: { artifactId: 'artifact-1', title: 'Persistent canvas', theme: 'light' },
    });

    const detached = await provider.close({ artifactId: 'artifact-1' });
    expect(detached.ok).toBe(true);
    expect(detached.detached).toBe(true);
    expect(stateStore.has('artifact-1')).toBe(true);
  });

  it('rehydrates artifact updates after recreating the provider and store', async () => {
    const workspacePath = mkdtempSync(join(tmpdir(), 'kbx-foundation-'));
    try {
      const session = {
        sessionId: 'session-one',
        workspacePath,
        rpc: { workspaces: { getWorkspace: vi.fn() } },
      };
      const bridge = { port: 3000, publishState: vi.fn() };
      const firstStore = createPersistentStore();
      const first = createCanvasProvider({ bridge, stateStore: firstStore });
      await first.open({ instanceId: 'one', session, input: { artifactId: 'stable-artifact', title: 'Original' } });
      const action = first.actions.find(({ name }) => name === 'append_item');
      expect((await action.handler({ instanceId: 'one', input: { id: 'item-1', title: 'Saved item' } })).ok).toBe(true);

      const secondStore = createPersistentStore();
      const second = createCanvasProvider({ bridge, stateStore: secondStore });
      const reopened = await second.open({
        instanceId: 'two',
        session: { ...session, workspacePath: undefined, rpc: { workspaces: { getWorkspace: async () => ({ path: workspacePath }) } } },
        input: { artifactId: 'stable-artifact', title: 'Ignored new title' },
      });
      expect(reopened.title).toBe('Original');
      expect(secondStore.get('stable-artifact').items).toEqual([
        expect.objectContaining({ id: 'item-1', title: 'Saved item' }),
      ]);
      await expect(second.open({
        instanceId: 'other',
        session: { ...session, sessionId: 'different-session' },
        input: { artifactId: 'stable-artifact' },
      })).rejects.toThrow('session');
    } finally {
      rmSync(workspacePath, { recursive: true, force: true });
    }
  });

  it('rejects persistence when the host does not provide a local session workspace', async () => {
    const store = createPersistentStore();
    const provider = createCanvasProvider({ bridge: { port: 3000 }, stateStore: store });
    const session = { sessionId: 'session-one', rpc: { workspaces: { getWorkspace: async () => ({ workspace: null }) } } };
    await expect(provider.open({ instanceId: 'one', session, input: { artifactId: 'artifact' } }))
      .rejects.toThrow('session workspace');
    expect(store.size).toBe(0);
    const action = provider.actions.find(({ name }) => name === 'append_item');
    expect((await action.handler({ instanceId: 'one', input: { title: 'Not saved' } })).ok).toBe(false);
  });

  it('surfaces corrupt persisted state without replacing it with a new artifact', async () => {
    const workspacePath = mkdtempSync(join(tmpdir(), 'kbx-foundation-'));
    try {
      const session = { sessionId: 'session-one', workspacePath };
      const bridge = { port: 3000 };
      const provider = createCanvasProvider({ bridge, stateStore: createPersistentStore() });
      await provider.open({ instanceId: 'one', session, input: { artifactId: 'artifact' } });
      const directory = join(workspacePath, 'files', 'kbx-canvas-foundation');
      const filename = readdirSync(directory).find(name => name.endsWith('.json'));
      writeFileSync(join(directory, filename), '{"invalid":true}');

      const reopened = createCanvasProvider({ bridge, stateStore: createPersistentStore() });
      await expect(reopened.open({ instanceId: 'two', session, input: { artifactId: 'artifact' } }))
        .rejects.toThrow('Invalid persisted canvas state');
    } finally {
      rmSync(workspacePath, { recursive: true, force: true });
    }
  });

  it('isolates a corrupt artifact while preserving and rehydrating other artifacts', async () => {
    const workspacePath = mkdtempSync(join(tmpdir(), 'kbx-foundation-'));
    try {
      const session = { sessionId: 'session-one', workspacePath };
      const bridge = { port: 3000 };
      const firstStore = createPersistentStore();
      const first = createCanvasProvider({ bridge, stateStore: firstStore });
      await first.open({ instanceId: 'broken', session, input: { artifactId: 'broken', title: 'Broken' } });
      const directory = join(workspacePath, 'files', 'kbx-canvas-foundation');
      const filename = join(directory, readdirSync(directory).find(name => name.endsWith('.json')));
      await first.open({ instanceId: 'valid', session, input: { artifactId: 'valid', title: 'Still available' } });
      const corrupt = '{"truncated":';
      writeFileSync(filename, corrupt);

      const reopenedStore = createPersistentStore();
      const reopened = createCanvasProvider({ bridge, stateStore: reopenedStore });
      const valid = await reopened.open({ instanceId: 'valid-again', session, input: { artifactId: 'valid' } });
      expect(valid.title).toBe('Still available');
      await expect(reopened.open({ instanceId: 'broken-again', session, input: { artifactId: 'broken' } }))
        .rejects.toThrow('Invalid persisted canvas state');
      expect(() => reopenedStore.set('broken', createFoundationState({ artifactId: 'broken' })))
        .toThrow('Invalid persisted canvas state');
      expect(readFileSync(filename, 'utf8')).toBe(corrupt);
      const server = await createBridge({ stateStore: reopenedStore });
      try {
        const origin = `http://127.0.0.1:${server.port}`;
        const headers = { origin, 'content-type': 'application/json', 'x-kbx-canvas-token': server.capability };
        expect((await fetch(`${origin}/api/canvas/valid`, { headers })).status).toBe(200);
        for (const path of [
          `/canvas/broken?capability=${server.capability}`,
          '/api/canvas/broken',
          `/api/canvas/broken/events?capability=${server.capability}`,
        ]) {
          const response = await fetch(`${origin}${path}`, { headers });
          expect(response.status).toBe(500);
          expect((await response.json()).error).toContain('Invalid persisted canvas state');
        }
        const response = await fetch(`${origin}/api/canvas/broken`, {
          method: 'POST', headers, body: JSON.stringify({ action: 'set_state', payload: { title: 'Overwrite' } }),
        });
        expect(response.status).toBe(500);
        expect(readFileSync(filename, 'utf8')).toBe(corrupt);
      } finally {
        await server.close();
      }
    } finally {
      rmSync(workspacePath, { recursive: true, force: true });
    }
  });

  it('rehydrates version-2 artifacts without a revision and persists the next revision', async () => {
    const workspacePath = mkdtempSync(join(tmpdir(), 'kbx-foundation-'));
    try {
      const session = { sessionId: 'session-one', workspacePath };
      const firstStore = createPersistentStore();
      await firstStore.initialize(session);
      firstStore.set('legacy', createFoundationState({ artifactId: 'legacy' }));
      const directory = join(workspacePath, 'files', 'kbx-canvas-foundation');
      const filename = join(directory, readdirSync(directory).find(name => name.endsWith('.json')));
      const oldState = JSON.parse(readFileSync(filename, 'utf8'));
      delete oldState.revision;
      writeFileSync(filename, JSON.stringify(oldState));
      const restored = createPersistentStore();
      await restored.initialize(session);
      expect(restored.get('legacy').revision).toBe(0);
      restored.set('legacy', applyAction(restored.get('legacy'), 'set_theme', { theme: 'light' }));
      const again = createPersistentStore();
      await again.initialize(session);
      expect(again.get('legacy')).toMatchObject({ revision: 1, theme: 'light' });
    } finally {
      rmSync(workspacePath, { recursive: true, force: true });
    }
  });

  it('isolates identical artifact IDs in different session workspaces', async () => {
    const firstPath = mkdtempSync(join(tmpdir(), 'kbx-foundation-a-'));
    const secondPath = mkdtempSync(join(tmpdir(), 'kbx-foundation-b-'));
    try {
      const firstStore = createPersistentStore();
      const secondStore = createPersistentStore();
      const first = createCanvasProvider({ bridge: { port: 3000 }, stateStore: firstStore });
      const second = createCanvasProvider({ bridge: { port: 3000 }, stateStore: secondStore });
      await first.open({ instanceId: 'one', session: { sessionId: 'one', workspacePath: firstPath }, input: { artifactId: 'shared', title: 'First' } });
      await second.open({ instanceId: 'two', session: { sessionId: 'two', workspacePath: secondPath }, input: { artifactId: 'shared', title: 'Second' } });
      expect(firstStore.get('shared').title).toBe('First');
      expect(secondStore.get('shared').title).toBe('Second');
    } finally {
      rmSync(firstPath, { recursive: true, force: true });
      rmSync(secondPath, { recursive: true, force: true });
    }
  });

  it('routes SDK canvas action input to the artifact opened by that instance', async () => {
    const stateStore = new Map();
    const provider = createCanvasProvider({
      bridge: { port: 3000, publishState: () => {} },
      stateStore,
    });

    expect(provider.inputSchema.properties.artifactId.type).toBe('string');
    await provider.open({ instanceId: 'panel-a', input: { artifactId: 'artifact-a' } });
    await provider.open({ instanceId: 'panel-b', input: { artifactId: 'artifact-b' } });

    const action = provider.actions.find(({ name }) => name === 'append_item');
    const result = await action.handler({
      instanceId: 'panel-a',
      actionName: 'append_item',
      input: { title: 'SDK action', status: 'done' },
    });

    expect(result.ok).toBe(true);
    expect(stateStore.get('artifact-a').items[0].title).toBe('SDK action');
    expect(stateStore.get('artifact-b').items).toHaveLength(0);
    const invalid = await action.handler({ instanceId: 'panel-a', input: { status: 'done' } });
    expect(invalid.ok).toBe(false);
    expect(stateStore.get('artifact-a').items).toHaveLength(1);
    const setState = provider.actions.find(({ name }) => name === 'set_state');
    await setState.handler({ instanceId: 'panel-a', input: { artifactId: 'artifact-b', title: 'Updated A' } });
    expect(stateStore.get('artifact-a').title).toBe('Updated A');
    expect(stateStore.get('artifact-b').title).not.toBe('Updated A');
    await provider.onClose({ instanceId: 'panel-a' });
    expect((await action.handler({ instanceId: 'panel-a', input: { title: 'Closed' } })).ok).toBe(false);
    expect((await action.handler({ instanceId: 'unknown', input: { title: 'Missing' } })).ok).toBe(false);
  });

  it('supports append_link and validates the matching action schema before mutation', () => {
    const state = createFoundationState({ artifactId: 'artifact-x', title: 'Link canvas' });
    const updated = applyAction(state, 'append_link', { label: 'Docs', href: 'https://example.com/docs' });

    expect(updated.links).toHaveLength(1);
    expect(updated.links[0].href).toBe('https://example.com/docs');
    expect(validateAgainstSchema(getActionInputSchema('append_link'), { label: 'Docs' }).valid).toBe(false);
  });

  it('accepts array fields in SDK set_state actions and rejects non-arrays', async () => {
    const stateStore = new Map();
    const provider = createCanvasProvider({
      bridge: { port: 3000, publishState: () => {} },
      stateStore,
    });
    await provider.open({ instanceId: 'panel-a', input: { artifactId: 'artifact-a' } });
    const setState = provider.actions.find(({ name }) => name === 'set_state');

    const empty = await setState.handler({ instanceId: 'panel-a', input: { items: [], links: [] } });
    expect(empty.ok).toBe(true);
    const populated = await setState.handler({
      instanceId: 'panel-a',
      input: { items: [{ title: 'Item' }], links: [{ href: 'https://example.com' }] },
    });
    expect(populated.ok).toBe(true);
    expect(populated.state.items).toHaveLength(1);
    expect(populated.state.links).toHaveLength(1);
    for (const invalid of [null, {}, 'invalid']) {
      expect((await setState.handler({ instanceId: 'panel-a', input: { items: invalid } })).ok).toBe(false);
      expect((await setState.handler({ instanceId: 'panel-a', input: { links: invalid } })).ok).toBe(false);
    }
    expect(stateStore.get('artifact-a').items).toHaveLength(1);
    expect(stateStore.get('artifact-a').links).toHaveLength(1);
  });

  it('accepts set_state without an artifact ID in the published schema', () => {
    const provider = createCanvasProvider({ bridge: { port: 3000 }, stateStore: new Map() });
    const setState = provider.actions.find(({ name }) => name === 'set_state');
    expect(validateAgainstSchema(setState.inputSchema, { items: [], links: [] }).valid).toBe(true);
    expect(validateAgainstSchema(getActionInputSchema('set_state'), { items: [], links: [] }).valid).toBe(false);
  });

  it('rejects malformed state array entries without throwing or changing state', async () => {
    const stateStore = new Map();
    const provider = createCanvasProvider({ bridge: { port: 3000 }, stateStore });
    await provider.open({ instanceId: 'panel-a', input: { artifactId: 'artifact-a' } });
    const setState = provider.actions.find(({ name }) => name === 'set_state');
    const initial = stateStore.get('artifact-a');

    for (const field of ['items', 'links']) {
      for (const invalid of [null, 'invalid', 2, []]) {
        const input = { [field]: [invalid] };
        expect(validateAgainstSchema(setState.inputSchema, input).valid).toBe(false);
        const result = await setState.handler({ instanceId: 'panel-a', input });
        expect(result.ok).toBe(false);
        expect(result.error).toContain(`${field}[0]`);
        expect(stateStore.get('artifact-a')).toBe(initial);
      }
    }
  });

  it('rejects unauthorized and cross-origin bridge mutations without changing persisted state', async () => {
    const workspacePath = mkdtempSync(join(tmpdir(), 'kbx-bridge-boundary-'));
    const stateStore = createPersistentStore();
    let bridge;
    try {
      await stateStore.initialize({ sessionId: 'boundary', workspacePath });
      const original = createFoundationState({ artifactId: 'boundary', title: 'Saved' });
      stateStore.set('boundary', original);
      const directory = join(workspacePath, 'files', 'kbx-canvas-foundation');
      const filename = join(directory, readdirSync(directory).find(name => name.endsWith('.json')));
      const saved = readFileSync(filename, 'utf8');
      bridge = await createBridge({ stateStore });
      const origin = `http://127.0.0.1:${bridge.port}`;
      const url = `${origin}/api/canvas/boundary`;
      const headers = {
        origin,
        'content-type': 'application/json',
        'x-kbx-canvas-token': bridge.capability,
      };
      const body = JSON.stringify({ action: 'set_state', payload: { title: 'Changed' } });

      for (const [changes, status] of [
        [{ 'x-kbx-canvas-token': undefined }, 403],
        [{ 'x-kbx-canvas-token': 'wrong' }, 403],
        [{ origin: undefined }, 403],
        [{ origin: 'null' }, 403],
        [{ origin: 'https://attacker.example' }, 403],
        [{ 'content-type': undefined }, 415],
        [{ 'content-type': 'text/plain' }, 415],
        [{ 'content-type': 'application/x-www-form-urlencoded' }, 415],
      ]) {
        const requestHeaders = { ...headers, ...changes };
        for (const key of Object.keys(requestHeaders)) {
          if (requestHeaders[key] === undefined) delete requestHeaders[key];
        }
        const response = await fetch(url, { method: 'POST', headers: requestHeaders, body });
        expect(response.status, JSON.stringify(changes)).toBe(status);
        expect(stateStore.get('boundary')).toEqual(original);
        expect(readFileSync(filename, 'utf8')).toBe(saved);
      }

      const wrongHostStatus = await new Promise((resolve, reject) => {
        const req = request(url, {
          method: 'POST',
          headers: { ...headers, host: `attacker.example:${bridge.port}` },
        }, (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        });
        req.on('error', reject);
        req.end(body);
      });
      expect(wrongHostStatus).toBe(403);
      expect(stateStore.get('boundary')).toEqual(original);
      expect(readFileSync(filename, 'utf8')).toBe(saved);

      expect((await fetch(`${origin}/canvas/boundary`)).status).toBe(403);
      expect((await fetch(url)).status).toBe(403);
      expect((await fetch(`${url}/events`)).status).toBe(403);
      const canvas = await fetch(`${origin}/canvas/boundary?capability=${bridge.capability}`);
      expect(canvas.status).toBe(200);
      expect(canvas.headers.get('referrer-policy')).toBe('no-referrer');
      expect(canvas.headers.get('cache-control')).toBe('no-store');
      const response = await fetch(url, { method: 'POST', headers, body });
      expect(response.status).toBe(200);
      const restored = createPersistentStore();
      await restored.initialize({ sessionId: 'boundary', workspacePath });
      expect(restored.get('boundary').title).toBe('Changed');
      const oldCapability = bridge.capability;
      await bridge.close();
      bridge = await createBridge({ stateStore: restored });
      const newUrl = `http://127.0.0.1:${bridge.port}/api/canvas/boundary`;
      expect((await fetch(newUrl, { headers: { 'x-kbx-canvas-token': oldCapability } })).status).toBe(403);
      expect((await fetch(newUrl, { headers: { 'x-kbx-canvas-token': bridge.capability } })).status).toBe(200);
    } finally {
      if (bridge) await bridge.close();
      rmSync(workspacePath, { recursive: true, force: true });
    }
  });

  it('serves canvas HTML and rejects malformed POST state updates through the validated boundary', async () => {
    const stateStore = new Map();
    const bridge = await createBridge({ stateStore, providerId: 'kbx-canvas-foundation' });

    stateStore.set('demo-canvas', createFoundationState({
      artifactId: 'demo-canvas',
      title: 'Demo canvas',
      items: [{ id: 'i-1', title: 'Example item', status: 'active' }],
      links: [{ id: 'l-1', label: 'Example link', href: 'https://example.com' }],
    }));

    const origin = `http://127.0.0.1:${bridge.port}`;
    const headers = { origin, 'content-type': 'application/json', 'x-kbx-canvas-token': bridge.capability };
    const pageResponse = await fetch(`${origin}/canvas/demo-canvas?artifactId=demo-canvas&capability=${bridge.capability}`);
    const pageText = await pageResponse.text();
    expect(pageResponse.status).toBe(200);
    expect(pageText).toContain('Demo canvas');

    const invalidUpdateResponse = await fetch(`http://127.0.0.1:${bridge.port}/api/canvas/demo-canvas`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'append_item', payload: { status: 'done' } }),
    });

    expect(invalidUpdateResponse.status).toBe(400);

    const validUpdateResponse = await fetch(`http://127.0.0.1:${bridge.port}/api/canvas/demo-canvas`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'append_item',
        payload: { title: 'Recorded task', status: 'done', description: 'Added through the generic API' },
      }),
    });

    expect(validUpdateResponse.status).toBe(200);
    const state = await validUpdateResponse.json();
    expect(state.items).toHaveLength(2);
    await bridge.close();
  });

  it('preserves UTF-8 characters split across HTTP request chunks', async () => {
    const stateStore = new Map();
    const bridge = await createBridge({ stateStore });
    try {
      const origin = `http://127.0.0.1:${bridge.port}`;
      const body = Buffer.from(JSON.stringify({ action: 'append_item', payload: { title: '日本語 café' } }));
      const split = body.indexOf(Buffer.from('本')) + 1;
      const response = await new Promise((resolve, reject) => {
        const req = request(`${origin}/api/canvas/unicode`, {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json', 'x-kbx-canvas-token': bridge.capability },
        }, res => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', chunk => { data += chunk; });
          res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
        });
        req.on('error', reject);
        req.write(body.subarray(0, split));
        setTimeout(() => req.end(body.subarray(split)), 30);
      });
      expect(response.status).toBe(200);
      expect(response.body.items[0].title).toBe('日本語 café');
      expect(stateStore.get('unicode').items[0].title).toBe('日本語 café');
    } finally {
      await bridge.close();
    }
  });

  it('reports storage failures without publishing or changing canvas state', async () => {
    const stateStore = new Map();
    const original = createFoundationState({ artifactId: 'save-failure', title: 'Saved' });
    stateStore.set('save-failure', original);
    stateStore.set = () => { throw new Error('Storage unavailable'); };
    const bridge = await createBridge({ stateStore });
    try {
      const response = await fetch(`http://127.0.0.1:${bridge.port}/api/canvas/save-failure`, {
        method: 'POST',
        headers: {
          origin: `http://127.0.0.1:${bridge.port}`,
          'content-type': 'application/json',
          'x-kbx-canvas-token': bridge.capability,
        },
        body: JSON.stringify({ action: 'set_state', payload: { title: 'Not saved' } }),
      });
      expect(response.status).toBe(500);
      expect((await response.json()).error).toContain('Storage unavailable');
      expect(stateStore.get('save-failure')).toBe(original);
    } finally {
      await bridge.close();
    }
  });

  it('escapes untrusted strings and prevents unsafe href interpolation in the renderer', () => {
    const html = renderCanvasDocument({
      artifactId: 'hijack',
      title: '<script>alert(1)</script>',
      theme: 'dark',
      status: 'ready',
      items: [{ title: '<img src=x onerror=alert(1)>', description: '<b>unsafe</b>', status: 'active' }],
      links: [{ label: '<svg/onload=alert(1)>', href: 'javascript:alert(1)' }],
    });

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('javascript:alert(1)');
    expect(html).toContain('data-invalid');
  });

  it('publishes bridge state changes after direct provider mutations and resolves validated actions', async () => {
    const stateStore = new Map();
    const bridge = {
      port: 3000,
      publishState: vi.fn(),
    };

    const provider = createCanvasProvider({ bridge, stateStore });
    const openResult = await provider.open({
      instanceId: 'panel-1',
      input: { artifactId: 'artifact-demo', title: 'Live canvas', theme: 'light' },
    });

    expect(openResult.status).toBe('ready');

    const result = await provider.invoke({
      action: 'append_item',
      payload: { artifactId: 'artifact-demo', title: 'Live task', status: 'done' },
    });

    expect(result.ok).toBe(true);
    expect(result.state.items[0].title).toBe('Live task');
    expect(bridge.publishState).toHaveBeenCalledTimes(1);

    const invalid = await provider.invoke({
      action: 'set_theme',
      payload: { artifactId: 'artifact-demo', theme: 'neon' },
    });

    expect(invalid.ok).toBe(false);
    expect(invalid.error).toContain('theme');
    expect(resolveActionRequest({
      stateStore,
      artifactId: 'artifact-demo',
      action: 'append_link',
      payload: { href: 'https://example.com/next', label: 'Next' },
      defaultTitle: 'KBX Canvas',
    }).ok).toBe(true);
  });
});
