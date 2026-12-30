import { describe, expect, it, vi, afterEach } from 'vitest';
import { toLogicalPath } from '@anokye-labs/kbexplorer-engine';
import { buildConfigFromManifest, buildKnowledgeBaseFromManifest, type RepoManifest } from '../packages/template-atlas/src/engine/local-loader';
import { DEFAULT_CONFIG } from '../packages/template-atlas/src/types';
import { fileNodeIdForPath, pathMappingsForConfig } from '../packages/template-atlas/src/engine/path-mappings';
import { resolveFileNodeAlias } from '../packages/template-atlas/src/representation/file-node-alias';
import { installInMemoryLocalStorage, installRemoteApiFetchMock, type RemoteApiFixture } from './golden/remote-api-fetch-mock';
import { readFileSync, readdirSync } from 'node:fs';
import { stringify } from 'yaml';

const logicalFileNodeId = (path: string, config: Parameters<typeof pathMappingsForConfig>[0]) =>
  `file-${toLogicalPath(path, pathMappingsForConfig(config))}`;

const configRaw = `
pathMappings:
  - from: packages/template-atlas/src
    to: src
  - from: packages/template-atlas/public
    to: public
  - from: packages/template-atlas/canvas.html
    to: canvas.html
`;

function fixture(config: string | null): RepoManifest {
  return {
    configRaw: config,
    authoredContent: {},
    tree: [
      { path: 'packages/template-atlas/src/views/ReadingView.tsx', type: 'blob' },
      { path: 'packages/template-atlas/public/favicon.svg', type: 'blob' },
      { path: 'packages/template-atlas/canvas.html', type: 'blob' },
      { path: 'packages/template-atlas/src/generated/repo-manifest.json', type: 'blob' },
      { path: 'src', type: 'tree' },
      { path: 'src/generated', type: 'tree' },
      { path: 'src/generated/repo-manifest.json', type: 'blob' },
    ],
    readme: null, issues: [], pullRequests: [], commits: [], generatedAt: '',
  };
}

function shippedRemoteFixture(): RemoteApiFixture {
  const remote = JSON.parse(readFileSync(new URL('./golden/fixtures/remote-api.json', import.meta.url), 'utf8')) as RemoteApiFixture;
  remote.tree = remote.tree.filter(item => item.path !== 'src' && !item.path.startsWith('src/'));
  remote.tree.push(
    { path: 'packages/template-atlas/src/views/ReadingView.tsx', type: 'blob' },
    { path: 'packages/template-atlas/src/template.ts', type: 'blob' },
  );
  const shipped = fixture(readFileSync(new URL('../content/config.yaml', import.meta.url), 'utf8'));
  const mappings = pathMappingsForConfig(buildConfigFromManifest(shipped));
  remote.files[`${remote.source.path ?? 'content'}/config.yaml`] += `\n${stringify({ pathMappings: mappings })}`;
  return remote;
}

afterEach(() => vi.restoreAllMocks());

describe('Atlas relocation mappings', () => {
  it('resolves old physical file links only to the same mapped source', async () => {
    const manifest = fixture(readFileSync(new URL('../content/config.yaml', import.meta.url), 'utf8'));
    manifest.tree.push(
      { path: 'packages/template-atlas/src/App.tsx', type: 'blob' },
      { path: 'packages/template-atlas/src/main.tsx', type: 'blob' },
      { path: 'packages/template-atlas/src/template.ts', type: 'blob' },
    );
    const config = buildConfigFromManifest(manifest);
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, config);
    for (const name of ['App.tsx', 'main.tsx']) {
      expect(resolveFileNodeAlias(`file-packages/template-atlas/src/${name}`, graph))
        .toBe(`file-src/${name}`);
    }
    expect(resolveFileNodeAlias('file-packages/template-atlas/src/template.ts', graph))
      .toBe('file-packages/template-atlas/src/template.ts');
    expect(resolveFileNodeAlias('file-packages/template-atlas/src/missing.tsx', graph))
      .toBe('file-packages/template-atlas/src/missing.tsx');
    expect(resolveFileNodeAlias('issue-42', graph)).toBe('issue-42');
    const app = graph.nodes.find(node => node.id === 'file-src/App.tsx')!;
    const differentSource = { ...graph, nodes: graph.nodes.map(node => node === app
      ? { ...node, source: { type: 'file' as const, path: 'src/App.tsx' } }
      : node) };
    expect(resolveFileNodeAlias('file-packages/template-atlas/src/App.tsx', differentSource))
      .toBe('file-packages/template-atlas/src/App.tsx');
    const ambiguous = { ...graph, nodes: [...graph.nodes, { ...app, id: 'file-another' }] };
    expect(resolveFileNodeAlias('file-packages/template-atlas/src/App.tsx', ambiguous))
      .toBe('file-packages/template-atlas/src/App.tsx');
    const existing = { ...graph, nodes: [...graph.nodes, { ...app, id: 'file-packages/template-atlas/src/App.tsx' }] };
    expect(resolveFileNodeAlias('file-packages/template-atlas/src/App.tsx', existing))
      .toBe('file-packages/template-atlas/src/App.tsx');
  });

  it('preserves the pre-existing Atlas template identity', async () => {
    const configRaw = readFileSync(new URL('../content/config.yaml', import.meta.url), 'utf8');
    const manifest = fixture(configRaw);
    manifest.tree.push({ path: 'packages/template-atlas/src/template.ts', type: 'blob' });
    const config = buildConfigFromManifest(manifest);
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, config);
    expect(graph.nodes.find(node => node.id === 'file-packages/template-atlas/src/template.ts')?.source)
      .toMatchObject({ type: 'file', path: 'packages/template-atlas/src/template.ts' });
    expect(graph.nodes.some(node => node.id === 'file-src/template.ts')).toBe(false);
    expect(graph.edges.some(edge =>
      edge.from === 'dir-packages/template-atlas' &&
      edge.to === 'file-packages/template-atlas/src/template.ts' &&
      edge.type === 'contains',
    )).toBe(true);
  });

  it('requires every top-level source entry to be explicitly mapped or intentionally unmapped', () => {
    const config = buildConfigFromManifest(fixture(readFileSync(new URL('../content/config.yaml', import.meta.url), 'utf8')));
    const prefix = 'packages/template-atlas/src/';
    const mapped = pathMappingsForConfig(config).filter(mapping => mapping.from.startsWith(prefix));
    const intentionallyUnmapped = ['template.ts'];
    const entries = readdirSync(new URL('../packages/template-atlas/src', import.meta.url))
      .filter(entry => !entry.startsWith('.')).sort();
    const mappedEntries = [...new Set(mapped.map(mapping => mapping.from.slice(prefix.length).split('/')[0]))];
    const classified = [...mappedEntries, ...intentionallyUnmapped];

    expect(new Set(classified).size).toBe(classified.length);
    expect(classified.sort()).toEqual(entries);
    for (const mapping of mapped) {
      expect(mapping.to).toBe(`src/${mapping.from.slice(prefix.length)}`);
      expect(logicalFileNodeId(mapping.from, config)).toBe(`file-${mapping.to}`);
    }
    for (const entry of intentionallyUnmapped) {
      expect(logicalFileNodeId(`${prefix}${entry}`, config)).toBe(`file-${prefix}${entry}`);
    }
  });

  it('inherits mapped-directory identity and permits a narrower mapping for an Atlas-native descendant', async () => {
    const config = buildConfigFromManifest(fixture(readFileSync(new URL('../content/config.yaml', import.meta.url), 'utf8')));
    const prefix = 'packages/template-atlas/src/views';
    const relocated = `${prefix}/existing/Old.tsx`;
    const native = `${prefix}/Native.tsx`;
    expect(logicalFileNodeId(native, config)).toBe('file-src/views/Native.tsx');
    const splitConfig = {
      ...config,
      pathMappings: [
        ...pathMappingsForConfig(config).filter(mapping => mapping.from !== prefix),
        { from: `${prefix}/existing`, to: 'src/views/existing' },
      ],
    };
    expect(logicalFileNodeId(relocated, splitConfig)).toBe('file-src/views/existing/Old.tsx');
    expect(logicalFileNodeId(native, splitConfig)).toBe(`file-${native}`);
    const manifest = fixture(null);
    manifest.tree = [{ path: relocated, type: 'blob' }, { path: native, type: 'blob' }];
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, splitConfig);
    expect(graph.nodes.find(node => node.id === 'file-src/views/existing/Old.tsx')?.source)
      .toMatchObject({ type: 'file', path: relocated });
    expect(graph.nodes.find(node => node.id === `file-${native}`)?.source)
      .toMatchObject({ type: 'file', path: native });
    expect(new Set(graph.nodes.map(node => node.id)).size).toBe(graph.nodes.length);
  });

  it('counts the relocated index as a root file in the shipped configuration', async () => {
    const manifest = fixture(readFileSync(new URL('../content/config.yaml', import.meta.url), 'utf8'));
    manifest.tree.push({ path: 'packages/template-atlas/index.html', type: 'blob' });
    const withoutIndexMapping = {
      ...manifest,
      configRaw: manifest.configRaw!.replace(/ {2}- from: packages\/template-atlas\/index\.html\r?\n {4}to: index\.html\r?\n/, ''),
    };
    const before = await buildKnowledgeBaseFromManifest(withoutIndexMapping, buildConfigFromManifest(withoutIndexMapping));
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest));
    expect(before.graph.nodes.find(node => node.id === 'repo-root')?.rawContent).toContain('1 root files');
    expect(graph.nodes.find(node => node.id === 'repo-root')?.rawContent).toContain('2 root files');
  });

  it('uses logical file identities while retaining physical paths and excluding the generated copy', async () => {
    const manifest = fixture(configRaw);
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest));
    const file = graph.nodes.find(node => node.id === 'file-src/views/ReadingView.tsx');
    expect(file?.source).toMatchObject({ type: 'file', path: 'packages/template-atlas/src/views/ReadingView.tsx' });
    expect(graph.nodes.some(node => node.id === 'file-packages/template-atlas/src/views/ReadingView.tsx')).toBe(false);
    expect(graph.nodes.some(node => node.id === 'dir-public')).toBe(true);
    expect(graph.nodes.find(node => node.id === 'repo-root')?.rawContent).toContain('1 root files');
  });

  it('loads a host-owned public overlay alongside the Atlas public assets', async () => {
    const manifest = fixture(readFileSync(new URL('../content/config.yaml', import.meta.url), 'utf8'));
    manifest.tree.push({ path: 'public', type: 'tree' }, { path: 'public/logo.svg', type: 'blob' });
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest));
    expect(graph.nodes.find(node => node.id === 'dir-public')?.rawContent).toContain('logo.svg');
    expect(graph.nodes.some(node => node.id === 'file-src/views/ReadingView.tsx')).toBe(true);
    const ids = graph.nodes.map(node => node.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('retains the root manifest when there is no relocated copy', async () => {
    const manifest = fixture(configRaw);
    manifest.tree = manifest.tree.filter(item => !item.path.startsWith('packages/'));
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest));
    expect(graph.nodes.find(node => node.id === 'file-src/generated/repo-manifest.json')?.source)
      .toMatchObject({ type: 'file', path: 'src/generated/repo-manifest.json' });
  });

  it.each([
    ['broad', configRaw],
    ['shipped', readFileSync(new URL('../content/config.yaml', import.meta.url), 'utf8')],
  ])('handles the root-generated manifest before the Atlas copy exists with %s mappings', async (_label, config) => {
    const manifest = fixture(config);
    manifest.tree = manifest.tree.filter(item =>
      item.path !== 'packages/template-atlas/src/generated/repo-manifest.json',
    );
    manifest.tree.push({ path: 'packages/template-atlas/src', type: 'tree' });
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest));
    expect(graph.nodes.find(node => node.id === 'file-src/views/ReadingView.tsx')?.source)
      .toMatchObject({ type: 'file', path: 'packages/template-atlas/src/views/ReadingView.tsx' });
  });

  it('still rejects other root source collisions before the Atlas manifest copy exists', async () => {
    const manifest = fixture(configRaw);
    manifest.tree = manifest.tree.filter(item =>
      item.path !== 'packages/template-atlas/src/generated/repo-manifest.json',
    );
    manifest.tree.push(
      { path: 'packages/template-atlas/src', type: 'tree' },
      { path: 'src/views/Other.tsx', type: 'blob' },
    );
    await expect(buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest)))
      .rejects.toThrow(/pathMappings collision/);
  });

  it('does not treat a directory named like the generated copy as the duplicate file', async () => {
    const manifest = fixture(configRaw);
    manifest.tree = manifest.tree.map(item =>
      item.path === 'packages/template-atlas/src/generated/repo-manifest.json'
        ? { ...item, type: 'tree' as const }
        : item,
    );
    await expect(buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest)))
      .rejects.toThrow(/pathMappings collision/);
  });

  it('does not remap unrelated repositories without an explicit mapping', async () => {
    const manifest = fixture(null);
    manifest.tree = manifest.tree.filter(item => !item.path.startsWith('src') && !item.path.endsWith('repo-manifest.json'));
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, DEFAULT_CONFIG);
    expect(graph.nodes.some(node => node.id === 'file-packages/template-atlas/src/views/ReadingView.tsx')).toBe(true);
    expect(graph.nodes.some(node => node.id === 'file-src/views/ReadingView.tsx')).toBe(false);
  });

  it('rejects genuine path collisions', async () => {
    const manifest = fixture(configRaw);
    manifest.tree.push({ path: 'src/views/Other.tsx', type: 'blob' });
    await expect(buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest)))
      .rejects.toThrow(/pathMappings collision/);
  });

  it('rejects genuine collisions with the shipped granular mappings', async () => {
    const manifest = fixture(readFileSync(new URL('../content/config.yaml', import.meta.url), 'utf8'));
    manifest.tree.push({ path: 'src/views/Other.tsx', type: 'blob' });
    await expect(buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest)))
      .rejects.toThrow(/pathMappings collision/);
  });

  it('rejects a malformed pathMappings value', () => {
    expect(() => pathMappingsForConfig(buildConfigFromManifest(fixture('pathMappings: invalid'))))
      .toThrow('pathMappings must be an array');
  });

  it.each([false, true])('links code paths to the graph file node with a host public overlay: %s', async overlay => {
    const manifest = fixture(configRaw);
    const atlas = 'packages/template-atlas/public/config.ts';
    manifest.tree.push({ path: atlas, type: 'blob' });
    if (overlay) manifest.tree.push({ path: 'public', type: 'tree' }, { path: 'public/config.ts', type: 'blob' });
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest));
    expect(fileNodeIdForPath(atlas, graph.nodes)).toBe(overlay ? `file-${atlas}` : 'file-public/config.ts');
    expect(fileNodeIdForPath('public/config.ts', graph.nodes)).toBe('file-public/config.ts');
    expect(fileNodeIdForPath('packages/template-atlas/src/views/ReadingView.tsx', graph.nodes))
      .toBe('file-src/views/ReadingView.tsx');
    expect(fileNodeIdForPath('src/views/Missing.tsx', graph.nodes)).toBeUndefined();
  });

  it('uses the configured mapping with the remote GitHub source', async () => {
    const remote = JSON.parse(readFileSync(new URL('./golden/fixtures/remote-api.json', import.meta.url), 'utf8')) as RemoteApiFixture;
    remote.tree = remote.tree.filter(item => item.path !== 'src' && !item.path.startsWith('src/'));
    remote.tree.push({ path: 'packages/template-atlas/src/views/ReadingView.tsx', type: 'blob' });
    remote.files[`${remote.source.path ?? 'content'}/config.yaml`] += `\n${configRaw}`;
    installInMemoryLocalStorage();
    installRemoteApiFetchMock(remote);
    const { loadRemoteKnowledgeBase } = await import('../packages/template-atlas/src/engine/remote-loader');
    const { graph } = await loadRemoteKnowledgeBase(remote.source);
    expect(graph.nodes.find(node => node.id === 'file-src/views/ReadingView.tsx')?.source)
      .toMatchObject({ type: 'file', path: 'packages/template-atlas/src/views/ReadingView.tsx' });
  });

  it.each(['summary', 'standard'] as const)('loads the %s preset without requiring the repository tree', async preset => {
    const remote = shippedRemoteFixture();
    installInMemoryLocalStorage();
    const spy = installRemoteApiFetchMock(remote);
    const serve = spy.getMockImplementation()!;
    spy.mockImplementation(async (input, init) => String(input).includes('/git/trees/')
      ? new Response('{}', { status: 503 })
      : serve(input, init));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { loadRemoteKnowledgeBase } = await import('../packages/template-atlas/src/engine/remote-loader');
    const { graph } = await loadRemoteKnowledgeBase(remote.source, preset);
    expect(graph.nodes.length).toBeGreaterThan(0);
    if (preset === 'summary') {
      expect(spy.mock.calls.some(([input]) => String(input).includes('/git/trees/'))).toBe(false);
    } else {
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Repository tree unavailable'), expect.anything());
    }
    warn.mockRestore();
  });

  it('preserves both existing and relocated identities with the shipped remote mappings', async () => {
    const remote = shippedRemoteFixture();
    installInMemoryLocalStorage();
    installRemoteApiFetchMock(remote);
    const { loadRemoteKnowledgeBase } = await import('../packages/template-atlas/src/engine/remote-loader');
    const { graph } = await loadRemoteKnowledgeBase(remote.source);
    expect(graph.nodes.find(node => node.id === 'file-src/views/ReadingView.tsx')?.source)
      .toMatchObject({ type: 'file', path: 'packages/template-atlas/src/views/ReadingView.tsx' });
    expect(graph.nodes.find(node => node.id === 'file-packages/template-atlas/src/template.ts')?.source)
      .toMatchObject({ type: 'file', path: 'packages/template-atlas/src/template.ts' });
    expect(graph.nodes.some(node => node.id === 'file-src/template.ts')).toBe(false);
    expect(graph.edges.some(edge =>
      edge.from === 'dir-packages/template-atlas' &&
      edge.to === 'file-packages/template-atlas/src/template.ts' &&
      edge.type === 'contains',
    )).toBe(true);
    expect(new Set(graph.nodes.map(node => node.id)).size).toBe(graph.nodes.length);
  });

  it('rejects genuine remote collisions with the shipped mappings', async () => {
    const remote = shippedRemoteFixture();
    remote.tree.push({ path: 'src/views/Other.tsx', type: 'blob' });
    installInMemoryLocalStorage();
    installRemoteApiFetchMock(remote);
    const { loadRemoteKnowledgeBase } = await import('../packages/template-atlas/src/engine/remote-loader');
    await expect(loadRemoteKnowledgeBase(remote.source)).rejects.toThrow(/pathMappings collision/);
  });
});
