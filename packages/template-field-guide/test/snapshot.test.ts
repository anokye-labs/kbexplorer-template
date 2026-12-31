import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildSnapshot, loadSnapshot } from '../snapshot';

const fixture = fileURLToPath(new URL('./fixtures/repo-manifest.json', import.meta.url));

describe('Field Guide build-time snapshot', () => {
  it('derives a graph with source text from the manifest', async () => {
    const snapshot = await loadSnapshot(fixture, { required: true });
    const graph = JSON.parse(snapshot!.json);
    const { authoredContent } = JSON.parse(readFileSync(fixture, 'utf8'));

    expect(snapshot!.fileName).toMatch(/^assets\/field-guide-snapshot-[0-9a-f]{10}\.json$/);
    expect(graph.nodes.map((node: { title: string }) => node.title)).toContain('Bundled orientation');
    expect(snapshot!.json).toContain('rate-limited visitors');
    expect(Object.keys(authoredContent)).toHaveLength(1);
  });

  it('fails a build that requires a missing manifest, and otherwise stays live', async () => {
    await expect(loadSnapshot(`${fixture}.missing`, { required: true })).rejects.toThrow(/manifest not found/);
    await expect(loadSnapshot(`${fixture}.missing`, { required: false })).resolves.toBeNull();
  });

  it('gives relocated files their configured logical ids', async () => {
    const manifest = JSON.parse(readFileSync(fixture, 'utf8'));
    const graph = JSON.parse((await buildSnapshot({
      ...manifest,
      configRaw: [
        'pathMappings:',
        '  - { from: packages/template-atlas/src, to: src }',
        '  - { from: packages/template-atlas/public, to: public }',
      ].join('\n'),
      tree: [
        ...['packages', 'packages/template-atlas', 'packages/template-atlas/src',
          'packages/template-atlas/public', 'public', 'src', 'src/generated']
          .map(path => ({ path, type: 'tree' })),
        { path: 'packages/template-atlas/src/main.ts', type: 'blob' },
        { path: 'packages/template-atlas/public/icon.svg', type: 'blob' },
        { path: 'public/host.svg', type: 'blob' },
        // Present before the Atlas build has copied it into the mapped directory.
        { path: 'src/generated/repo-manifest.json', type: 'blob' },
      ],
    })).json);
    const ids = graph.nodes.map((node: { id: string }) => node.id);

    expect(ids).toContain('file-src/main.ts');
    expect(ids).not.toContain('file-packages/template-atlas/src/main.ts');
  });

  it('names the repository root after the configured repository, ignoring blank values', async () => {
    const manifest = JSON.parse(readFileSync(fixture, 'utf8'));
    const rootOf = async (repo: string) => JSON.parse((await buildSnapshot(manifest, undefined, { owner: 'octo', repo })).json)
      .nodes.find((node: { id: string }) => node.id === 'repo-root');

    expect(await rootOf(' host-project ')).toMatchObject({
      title: 'host-project',
      rawContent: expect.stringContaining('## host-project\n'),
    });
    expect((await rootOf('  ')).title).toBe('kbexplorer');
  });

  it('loads provider modules from the provider root', async () => {
    const root = mkdtempSync(join(tmpdir(), 'field-guide-provider-'));
    try {
      writeFileSync(join(root, 'provider.mjs'), `export default () => ({
        id: 'example', name: 'Example',
        resolve: async () => ({ edges: [], nodes: [{
          id: 'from-provider', title: 'From provider', cluster: 'basics', content: '',
          rawContent: '', connections: [], source: { type: 'external', provider: 'example' },
        }] }),
      });`);
      const manifest = JSON.parse(readFileSync(fixture, 'utf8'));
      const snapshot = await buildSnapshot(
        { ...manifest, configRaw: 'providers:\n  - module: ./provider.mjs\n' },
        root,
      );

      expect(snapshot.json).toContain('From provider');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
