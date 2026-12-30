import { describe, expect, it, vi, afterEach } from 'vitest';
import { buildConfigFromManifest, buildKnowledgeBaseFromManifest, type RepoManifest } from '../packages/template-atlas/src/engine/local-loader';
import { DEFAULT_CONFIG } from '../packages/template-atlas/src/types';
import { logicalFileNodeId, pathMappingsForConfig } from '../packages/template-atlas/src/engine/path-mappings';
import { installInMemoryLocalStorage, installRemoteApiFetchMock, type RemoteApiFixture } from './golden/remote-api-fetch-mock';
import { readFileSync, readdirSync } from 'node:fs';
import { stringify } from 'yaml';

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
  it('preserves the pre-existing Atlas template identity without leaving source entries unmapped', async () => {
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

    const intentionallyUnmapped = new Set(['template.ts']);
    for (const entry of readdirSync(new URL('../packages/template-atlas/src', import.meta.url))) {
      if (entry.startsWith('.')) continue;
      const physical = `packages/template-atlas/src/${entry}`;
      const logical = intentionallyUnmapped.has(entry) ? physical : `src/${entry}`;
      expect(logicalFileNodeId(physical, config), physical).toBe(`file-${logical}`);
    }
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

  it('linkifies physical code paths using the same logical identity as the graph', () => {
    const config = buildConfigFromManifest(fixture(configRaw));
    expect(logicalFileNodeId('packages/template-atlas/src/views/ReadingView.tsx', config))
      .toBe('file-src/views/ReadingView.tsx');
    expect(logicalFileNodeId('packages/template-atlas/src/views/ReadingView.tsx', DEFAULT_CONFIG))
      .toBe('file-packages/template-atlas/src/views/ReadingView.tsx');
    expect(() => pathMappingsForConfig(buildConfigFromManifest(fixture('pathMappings: invalid'))))
      .toThrow('pathMappings must be an array');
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
