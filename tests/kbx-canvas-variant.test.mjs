import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvasFoundation } from '../.github/extensions/kbx-canvas-foundation/index.mjs';
import { createSampleVariant } from './fixtures/canvas-variant/variant.mjs';

describe('public canvas variant contract', () => {
  it('validates replacement and duplicate identities on the complete normalized variant state', async () => {
    const workspacePath = mkdtempSync(join(tmpdir(), 'canvas-identities-'));
    const variant = await createCanvasFoundation({
      id: 'unique-items', rendererPath: fileURLToPath(new URL('./fixtures/canvas-variant/renderer.mjs', import.meta.url)),
      validateState(state) {
        const ids = state.items.map(item => item.id);
        return state.metadata.required === true && new Set(ids).size === ids.length
          ? [] : ['required metadata and unique item ids are required'];
      },
    });
    try {
      await variant.provider.open({
        session: { sessionId: 'session', workspacePath }, instanceId: 'one',
        input: { artifactId: 'graph', items: [{ id: 'a', title: 'A' }], metadata: { required: true, extra: 1 } },
      });
      for (const [action, payload] of [
        ['append_item', { id: ' a ', title: 'Duplicate' }],
        ['replace_state', { items: [{ id: 'a' }, { id: ' a ' }], metadata: { required: true } }],
        ['replace_state', { title: 'Missing required variant data' }],
      ]) {
        const result = await variant.provider.invoke({ artifactId: 'graph', action, payload });
        expect(result.ok).toBe(false);
        expect(result.error).toContain('required metadata and unique item ids');
      }
      const merged = await variant.provider.invoke({ artifactId: 'graph', action: 'set_state', payload: { title: 'Merged' } });
      expect(merged.ok).toBe(true);
      expect(merged.state.metadata).toEqual({ required: true, extra: 1 });
      const replaced = await variant.provider.invoke({
        artifactId: 'graph', action: 'replace_state', payload: { metadata: { required: true } },
      });
      expect(replaced.ok).toBe(true);
      expect(replaced.state).toMatchObject({ items: [], metadata: { required: true }, revision: 2 });
    } finally {
      await variant.close();
      rmSync(workspacePath, { recursive: true, force: true });
    }
  });

  it('validates independent domain data and preserves it across actions, panels and rehydration', async () => {
    const workspacePath = mkdtempSync(join(tmpdir(), 'canvas-variant-'));
    const session = { sessionId: 'session', workspacePath };
    const first = await createSampleVariant();
    let restored;
    try {
      const input = {
        artifactId: 'graph',
        metadata: { sample: { version: 1, edges: [{ from: 'a', to: 'b' }] } },
      };
      const opened = await first.provider.open({ session, instanceId: 'one', input });
      await first.provider.open({ session, instanceId: 'two', input });
      const invalid = await first.provider.invoke({
        artifactId: 'graph', action: 'set_state', payload: { metadata: { sample: { version: 2 } } },
      });
      expect(invalid.ok).toBe(false);
      const canvasUrl = new URL(opened.url);
      const response = await fetch(`${canvasUrl.origin}/api/canvas/graph`, {
        method: 'POST',
        headers: {
          origin: canvasUrl.origin,
          'content-type': 'application/json',
          'x-kbx-canvas-token': canvasUrl.searchParams.get('capability'),
        },
        body: JSON.stringify({ action: 'set_state', payload: { metadata: { sample: { version: 2 } } } }),
      });
      expect(response.status).toBe(400);
      const theme = await first.provider.actions.find(action => action.name === 'set_theme')
        .handler({ instanceId: 'two', input: { theme: 'light' } });
      expect(theme.state.metadata).toEqual(input.metadata);
      expect(theme.state.revision).toBe(1);
      await first.close();
      restored = await createSampleVariant();
      const restoredOpen = await restored.provider.open({ session, instanceId: 'three', input: { artifactId: 'graph' } });
      const restoredUrl = new URL(restoredOpen.url);
      const restoredResponse = await fetch(`${restoredUrl.origin}/api/canvas/graph`, {
        headers: { 'x-kbx-canvas-token': restoredUrl.searchParams.get('capability') },
      });
      const state = await restoredResponse.json();
      expect(state.metadata).toEqual(input.metadata);
      expect(state.theme).toBe('light');
      expect(state.revision).toBe(1);
    } finally {
      await (restored ?? first).close();
      rmSync(workspacePath, { recursive: true, force: true });
    }
  });

  it('rejects invalid initial and persisted variant data without overwriting it', async () => {
    const workspacePath = mkdtempSync(join(tmpdir(), 'canvas-invalid-'));
    const session = { sessionId: 'session', workspacePath };
    let variant = await createSampleVariant();
    try {
      await expect(variant.provider.open({ session, instanceId: 'bad', input: { artifactId: 'graph' } }))
        .rejects.toThrow('metadata.sample');
      await variant.provider.open({
        session, instanceId: 'good',
        input: { artifactId: 'graph', metadata: { sample: { version: 1, edges: [] } } },
      });
      await variant.close();
      const directory = join(workspacePath, 'files', 'kbx-canvas-variant-sample-relationships');
      const file = join(directory, readdirSync(directory)[0]);
      const state = JSON.parse(readFileSync(file, 'utf8'));
      state.metadata.sample.version = 2;
      const content = JSON.stringify(state);
      writeFileSync(file, content);
      variant = await createSampleVariant();
      await expect(variant.provider.open({ session, instanceId: 'restored', input: { artifactId: 'graph' } }))
        .rejects.toThrow('metadata.sample');
      expect(readFileSync(file, 'utf8')).toBe(content);
    } finally {
      await variant.close();
      rmSync(workspacePath, { recursive: true, force: true });
    }
  });
});
