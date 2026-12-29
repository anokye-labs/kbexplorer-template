import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFoundationState } from '../.github/extensions/kbx-canvas-foundation/src/contracts.mjs';
import { createBridge } from '../.github/extensions/kbx-canvas-foundation/src/http-server.mjs';
import { createCanvasProvider } from '../.github/extensions/kbx-canvas-foundation/src/provider.mjs';
import { createPersistentStore } from '../.github/extensions/kbx-canvas-foundation/src/store.mjs';

describe('generic canvas provider contract', () => {
  it('rehydrates generated identities without rewriting or duplicating state on repeated opens', async () => {
    const workspacePath = mkdtempSync(join(tmpdir(), 'canvas-contract-'));
    try {
      const session = { sessionId: 'session', workspacePath };
      const bridge = { port: 3000, capability: 'test-capability', publishState: vi.fn() };
      const firstStore = createPersistentStore();
      const first = createCanvasProvider({ bridge, stateStore: firstStore });
      await first.open({
        session,
        instanceId: 'first-panel',
        input: {
          artifactId: 'shared artifact',
          title: 'Original',
          items: [{ title: 'First item' }],
          links: [{ label: 'Reference', href: 'https://example.com' }],
          metadata: { category: 'example' },
        },
      });
      const append = first.actions.find(action => action.name === 'append_item');
      expect((await append.handler({ instanceId: 'first-panel', input: { title: 'Second item' } })).ok).toBe(true);
      const expected = firstStore.get('shared-artifact');
      expect(expected.items.map(item => item.id)).toEqual([expect.any(String), expect.any(String)]);
      expect(new Set(expected.items.map(item => item.id)).size).toBe(2);
      expect(expected.links[0].id).toEqual(expect.any(String));

      const directory = join(workspacePath, 'files', 'kbx-canvas-foundation');
      const [filename] = readdirSync(directory);
      const persisted = readFileSync(join(directory, filename), 'utf8');
      await first.close({ instanceId: 'first-panel', artifactId: 'shared-artifact' });

      const restoredStore = createPersistentStore();
      const restored = createCanvasProvider({ bridge, stateStore: restoredStore });
      for (const instanceId of ['second-panel', 'third-panel', 'second-panel']) {
        const opened = await restored.open({
          session,
          instanceId,
          input: { artifactId: 'shared artifact', title: 'Ignored', items: [{ title: 'Not added' }] },
        });
        const url = new URL(opened.url);
        expect(url.searchParams.get('artifactId')).toBe('shared-artifact');
        expect(url.searchParams.get('instanceId')).toBe(instanceId);
        expect(opened.title).toBe('Original');
        expect(restoredStore.get('shared-artifact')).toEqual(expected);
        expect(readFileSync(join(directory, filename), 'utf8')).toBe(persisted);
        expect(readdirSync(directory)).toEqual([filename]);
      }
      expect(bridge.publishState).toHaveBeenCalledTimes(1);
      const setTheme = restored.actions.find(action => action.name === 'set_theme');
      const updated = await setTheme.handler({ instanceId: 'third-panel', input: { theme: 'light' } });
      expect(updated.ok).toBe(true);
      expect(updated.state).toMatchObject({
        artifactId: expected.artifactId,
        revision: expected.revision + 1,
        items: expected.items,
        links: expected.links,
        metadata: expected.metadata,
      });
      const lastStore = createPersistentStore();
      await lastStore.initialize(session);
      expect(lastStore.get('shared-artifact')).toEqual(updated.state);
    } finally {
      rmSync(workspacePath, { recursive: true, force: true });
    }
  });

  it('validates provider and HTTP actions before mutation and applies valid actions consistently', async () => {
    const initial = createFoundationState({
      artifactId: 'example',
      title: 'Original',
      items: [{ id: 'existing', title: 'Existing' }],
      metadata: { source: 'fixture' },
    });
    const providerStore = new Map([['example', structuredClone(initial)]]);
    const httpStore = new Map([['example', structuredClone(initial)]]);
    const publishState = vi.fn();
    const provider = createCanvasProvider({ bridge: { port: 3000, publishState }, stateStore: providerStore });
    const bridge = await createBridge({ stateStore: httpStore });
    try {
      await provider.open({ instanceId: 'panel', input: { artifactId: 'example' } });
      const origin = `http://127.0.0.1:${bridge.port}`;
      const url = `${origin}/api/canvas/example`;
      const headers = { origin, 'content-type': 'application/json', 'x-kbx-canvas-token': bridge.capability };
      const invalid = [
        ['unknown', {}],
        ['append_item', {}],
        ['append_item', { title: 'Invalid', status: 'unknown' }],
        ['append_link', { label: 'Missing address' }],
        ['set_theme', { theme: 'unknown' }],
        ['set_state', { items: [null] }],
        ['set_state', { links: 'invalid' }],
      ];
      for (const [action, payload] of invalid) {
        const result = await provider.invoke({ artifactId: 'example', action, payload });
        const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ action, payload }) });
        expect(result.ok, action).toBe(false);
        expect(result.error).toBeTruthy();
        expect(response.status, action).toBe(400);
        expect((await response.json()).errors.length).toBeGreaterThan(0);
        expect(providerStore.get('example')).toEqual(initial);
        expect(httpStore.get('example')).toEqual(initial);
      }
      expect(publishState).not.toHaveBeenCalled();

      const actions = [
        ['append_item', { id: 'new', title: 'New', status: 'done' }],
        ['append_link', { id: 'reference', href: 'https://example.com', label: 'Reference' }],
        ['set_theme', { theme: 'sepia' }],
        ['set_state', { title: 'Updated', metadata: { label: 'value' } }],
      ];
      for (const [action, payload] of actions) {
        const result = await provider.invoke({ artifactId: 'example', action, payload });
        const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ action, payload }) });
        expect(result.ok, action).toBe(true);
        expect(response.status, action).toBe(200);
        const httpState = await response.json();
        expect(httpState).toEqual({ ...result.state, updatedAt: httpState.updatedAt });
      }
      expect(providerStore.get('example')).toMatchObject({
        artifactId: 'example',
        title: 'Updated',
        theme: 'sepia',
        revision: initial.revision + actions.length,
        items: [{ id: 'existing' }, { id: 'new' }],
        links: [{ id: 'reference' }],
        metadata: { source: 'fixture', label: 'value' },
      });
      expect(publishState).toHaveBeenCalledTimes(actions.length);
      const replacement = { metadata: { replacement: true } };
      const replaced = await provider.invoke({ artifactId: 'example', action: 'replace_state', payload: replacement });
      const replaceResponse = await fetch(url, {
        method: 'POST', headers, body: JSON.stringify({ action: 'replace_state', payload: replacement }),
      });
      expect(replaced.ok).toBe(true);
      expect(replaceResponse.status).toBe(200);
      const httpReplacement = await replaceResponse.json();
      expect(httpReplacement).toEqual({ ...replaced.state, updatedAt: httpReplacement.updatedAt });
      expect(httpReplacement).toMatchObject({ title: 'KBX Canvas', theme: 'dark', items: [], links: [], metadata: replacement.metadata });
      const invalidReplace = await fetch(url, {
        method: 'POST', headers, body: JSON.stringify({ action: 'replace_state', payload: { items: [null] } }),
      });
      expect(invalidReplace.status).toBe(400);
      expect(httpStore.get('example')).toEqual(httpReplacement);
      const get = await fetch(url, { headers: { 'x-kbx-canvas-token': bridge.capability } });
      expect(await get.json()).toEqual(httpStore.get('example'));
    } finally {
      await bridge.close();
    }
  });
});
