import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, it, vi } from 'vitest';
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

  it('allows a valid empty manifest to produce a snapshot', async () => {
    const manifest = JSON.parse(readFileSync(fixture, 'utf8'));
    const snapshot = await buildSnapshot({
      ...manifest,
      configRaw: null,
      tree: [],
      authoredContent: {},
    });
    expect(JSON.parse(snapshot.json).nodes).toEqual([]);
  });

  it('rejects malformed manifests separately from empty graphs', async () => {
    const root = mkdtempSync(join(tmpdir(), 'field-guide-invalid-'));
    try {
      const path = join(root, 'manifest.json');
      writeFileSync(path, '{invalid');
      await expect(loadSnapshot(path, { required: true })).rejects.toThrow(SyntaxError);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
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

  it('names the repository root from manifest metadata over build settings, unless config names a source', async () => {
    const manifest = JSON.parse(readFileSync(fixture, 'utf8'));
    manifest.repoMetadata = {
      name: 'host-repo', description: '', html_url: '', homepage: '', default_branch: 'main',
      stargazers_count: 0, forks_count: 0, private: false, topics: [],
      primary_language: '', languages: [], owner: { login: 'host-owner', avatar_url: '' },
    };
    const rootOf = async (configRaw: string | null) => JSON.parse((await buildSnapshot(
      { ...manifest, configRaw },
      undefined,
      { owner: 'anokye-labs', repo: 'kbexplorer-template' },
    )).json).nodes.find((node: { id: string }) => node.id === 'repo-root');

    expect((await rootOf(null)).title).toBe('host-repo');
    expect((await rootOf('source:\n  owner: acme\n  repo: handbook\n')).title).toBe('handbook');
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

  it('passes configured branch and path to providers while retaining source defaults', async () => {
    const root = mkdtempSync(join(tmpdir(), 'field-guide-source-'));
    try {
      writeFileSync(join(root, 'provider.mjs'), `export default () => ({
        id: 'source-provider', name: 'Source provider',
        resolve: async ({ config }) => ({ edges: [], nodes: [{
          id: 'source-node', title: 'Source node', cluster: 'basics', content: '',
          rawContent: JSON.stringify(config.source), connections: [],
          source: { type: 'external', provider: 'source-provider' },
        }] }),
      });`);
      const manifest = JSON.parse(readFileSync(fixture, 'utf8'));
      const sourceFor = async (source: string) => {
        const graph = JSON.parse((await buildSnapshot({
          ...manifest,
          configRaw: `source:\n${source}\nproviders:\n  - module: ./provider.mjs\n`,
        }, root, { owner: 'fallback-owner', repo: 'fallback-repo' })).json);
        const node = graph.nodes.find((entry: { id: string }) => entry.id === 'source-node');
        return JSON.parse(node.rawContent);
      };

      expect(await sourceFor('  branch: release\n  path: handbook')).toMatchObject({
        owner: 'fallback-owner', repo: 'fallback-repo', branch: 'release', path: 'handbook',
      });
      expect(await sourceFor('  repo: configured-repo\n  path: ""')).toMatchObject({
        owner: 'fallback-owner', repo: 'configured-repo', branch: 'main', path: '',
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('builds a snapshot from a nested checkout host manifest and provider', async () => {
    const root = mkdtempSync(join(tmpdir(), 'field-guide-host-'));
    try {
      mkdirSync(join(root, 'src', 'generated'), { recursive: true });
      const manifest = JSON.parse(readFileSync(fixture, 'utf8'));
      manifest.configRaw = 'providers:\n  - module: ./provider.mjs\n';
      writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));
      writeFileSync(join(root, 'provider.mjs'), `export default () => ({
        id: 'host-provider', name: 'Host provider',
        resolve: async () => ({ edges: [], nodes: [{
          id: 'host-node', title: 'Host provider node', cluster: 'basics', content: '',
          rawContent: '', connections: [], source: { type: 'external', provider: 'host-provider' },
        }] }),
      });`);
      vi.stubEnv('VITE_KB_HOST_ROOT', root);
      vi.stubEnv('VITE_KB_LOCAL', 'true');
      const output = await build({
        configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
        root: fileURLToPath(new URL('../', import.meta.url)),
        build: { write: false },
        logLevel: 'silent',
      });
      const bundle = Array.isArray(output) ? output[0] : output;
      if (!('output' in bundle)) throw new Error('Expected build output, not a watcher');
      const snapshot = bundle.output.find(asset => asset.fileName.startsWith('assets/field-guide-snapshot-'));

      expect(snapshot?.type).toBe('asset');
      expect(snapshot && 'source' in snapshot ? snapshot.source.toString() : '').toContain('Host provider node');
    } finally {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('builds from the host of an installed .kbx checkout without a host override', async () => {
    const root = mkdtempSync(join(tmpdir(), 'field-guide-installed-'));
    try {
      const template = join(root, '.kbx');
      const pkg = join(template, 'packages', 'template-field-guide');
      mkdirSync(pkg, { recursive: true });
      mkdirSync(join(template, 'src', 'generated'), { recursive: true });
      for (const file of ['vite.config.ts', 'snapshot.ts']) {
        copyFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), join(pkg, file));
      }
      symlinkSync(fileURLToPath(new URL('../../../node_modules', import.meta.url)), join(template, 'node_modules'), 'dir');
      const manifest = JSON.parse(readFileSync(fixture, 'utf8'));
      manifest.configRaw = 'providers:\n  - module: ./provider.mjs\n';
      writeFileSync(join(template, 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));
      writeFileSync(join(root, 'provider.mjs'), `export default () => ({
        id: 'installed-provider', name: 'Installed provider',
        resolve: async () => ({ edges: [], nodes: [{
          id: 'installed-node', title: 'Installed host provider', cluster: 'basics', content: '',
          rawContent: '', connections: [], source: { type: 'external', provider: 'installed-provider' },
        }] }),
      });`);
      vi.stubEnv('VITE_KB_HOST_ROOT', undefined);
      vi.stubEnv('VITE_KB_LOCAL', 'true');
      const output = await build({
        configFile: join(pkg, 'vite.config.ts'),
        root: fileURLToPath(new URL('../', import.meta.url)),
        build: { write: false },
        logLevel: 'silent',
      });
      const bundle = Array.isArray(output) ? output[0] : output;
      if (!('output' in bundle)) throw new Error('Expected build output, not a watcher');
      const snapshot = bundle.output.find(asset => asset.fileName.startsWith('assets/field-guide-snapshot-'));
      expect(snapshot && 'source' in snapshot ? snapshot.source.toString() : '').toContain('Installed host provider');
    } finally {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
