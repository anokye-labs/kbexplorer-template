import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildManifest, FileSystemSource } from '@anokye-labs/kbexplorer-engine/sources';
import { buildBriefSnapshot } from '../scripts/brief-snapshot.mjs';

describe('Brief build snapshot', () => {
  let root;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'brief-snapshot-'));
    mkdirSync(join(root, 'content'));
    writeFileSync(join(root, 'content', 'overview.md'), '---\nid: host-overview\ntitle: Host overview\n---\n\nHost content.\n');
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('builds a local snapshot when the host has no generated manifest', async () => {
    const snapshot = await buildBriefSnapshot(root);
    expect(snapshot.graph.nodes.some(node => node.title === 'Host overview')).toBe(true);
    expect(snapshot.repository).toBeNull();
  });

  it('uses the host manifest and its work items rather than a live API', async () => {
    const manifest = await buildManifest(new FileSystemSource(root));
    manifest.configRaw = 'source:\n  owner: other-owner\n  repo: other-repo\n';
    const fixture = JSON.parse(readFileSync(resolve('tests/golden/fixtures/remote-api.json'), 'utf8'));
    manifest.issues = fixture.issues.filter(issue => issue.number === 58);
    manifest.repoMetadata = {
      name: 'host-repo',
      description: '', html_url: '', homepage: '', default_branch: 'main',
      stargazers_count: 0, forks_count: 0, private: false, topics: [],
      primary_language: '', languages: [],
      owner: { login: 'host-owner', avatar_url: '' },
    };
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));

    const snapshot = await buildBriefSnapshot(root);
    expect(snapshot.graph.nodes.some(node => node.title === 'Host overview')).toBe(true);
    expect(snapshot.graph.nodes.some(node => node.source.type === 'issue' && node.source.number === 58)).toBe(true);
    expect(snapshot.repository).toEqual({ owner: 'other-owner', repo: 'other-repo' });
  });

  it('uses an installed .kbx manifest with augmented work items', async () => {
    const manifest = await buildManifest(new FileSystemSource(root));
    const fixture = JSON.parse(readFileSync(resolve('tests/golden/fixtures/remote-api.json'), 'utf8'));
    manifest.issues = fixture.issues.filter(issue => issue.number === 58);
    mkdirSync(join(root, '.kbx', 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, '.kbx', 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));

    const snapshot = await buildBriefSnapshot(root);
    expect(snapshot.graph.nodes.some(node => node.title === 'Host overview')).toBe(true);
    expect(snapshot.graph.nodes.some(node => node.source.type === 'issue' && node.source.number === 58)).toBe(true);
  });

  it('prefers the host root manifest when both manifest locations exist', async () => {
    const manifest = await buildManifest(new FileSystemSource(root));
    const fixture = JSON.parse(readFileSync(resolve('tests/golden/fixtures/remote-api.json'), 'utf8'));
    manifest.issues = fixture.issues.filter(issue => issue.number === 58);
    mkdirSync(join(root, '.kbx', 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, '.kbx', 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));
    manifest.issues = [];
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));

    const snapshot = await buildBriefSnapshot(root);
    expect(snapshot.graph.nodes.some(node => node.title === 'Host overview')).toBe(true);
    expect(snapshot.graph.nodes.some(node => node.source.type === 'issue' && node.source.number === 58)).toBe(false);
  });

  it('uses configured source identity if the manifest has no repository metadata', async () => {
    const manifest = await buildManifest(new FileSystemSource(root));
    manifest.configRaw = 'source:\n  owner: configured-owner\n  repo: configured-repo\n';
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));
    const snapshot = await buildBriefSnapshot(root);
    expect(snapshot.repository).toEqual({ owner: 'configured-owner', repo: 'configured-repo' });
  });

  it('applies host configuration and custom content paths without a manifest', async () => {
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'config.yaml'), 'source:\n  owner: acme\n  repo: handbook\n  path: docs\nclusters:\n  special:\n    name: Special\n    color: "#123456"\n');
    writeFileSync(join(root, 'docs', 'guide.md'), '---\nid: custom-guide\ntitle: Custom guide\ncluster: special\n---\n\nGuide.\n');
    const snapshot = await buildBriefSnapshot(root);
    expect(snapshot.graph.nodes.find(node => node.id === 'custom-guide')).toMatchObject({ cluster: 'special' });
    expect(snapshot.repository).toEqual({ owner: 'acme', repo: 'handbook' });
    expect(snapshot.graph.nodes.find(node => node.id === 'repo-root')?.title).toContain('handbook');
  });

  it('acquires mapped authored content when the host has no manifest', async () => {
    rmSync(join(root, 'content'), { recursive: true });
    mkdirSync(join(root, 'manual'));
    mkdirSync(join(root, 'public'));
    mkdirSync(join(root, 'packages', 'template-atlas', 'public'), { recursive: true });
    writeFileSync(join(root, 'public', 'logo.svg'), 'host');
    writeFileSync(join(root, 'packages', 'template-atlas', 'public', 'logo.svg'), 'atlas');
    writeFileSync(join(root, 'config.yaml'), 'pathMappings:\n  - from: manual\n    to: content\n  - from: packages/template-atlas/public\n    to: public\n');
    writeFileSync(join(root, 'manual', 'guide.md'), '---\nid: mapped-guide\ntitle: Mapped guide\n---\n\nMapped body.\n');
    const snapshot = await buildBriefSnapshot(root);
    expect(snapshot.graph.nodes.find(node => node.id === 'mapped-guide')).toMatchObject({
      title: 'Mapped guide', rawContent: expect.stringContaining('Mapped body.'),
    });
    expect(snapshot.graph.nodes.find(node => node.id === 'dir-public')?.rawContent).toContain('logo.svg');
  });

  it('rejects malformed mappings before filesystem acquisition', async () => {
    writeFileSync(join(root, 'content', 'config.yaml'), 'pathMappings: invalid\n');
    await expect(buildBriefSnapshot(root)).rejects.toThrow('pathMappings must be an array');
  });

  it.each([false, true])('loads host-relative providers with manifest=%s', async withManifest => {
    mkdirSync(join(root, 'providers'));
    writeFileSync(join(root, 'providers', 'custom.mjs'), `export default config => ({
      id: 'custom', name: 'Custom',
      async resolve() { return { nodes: [{
        id: 'custom-node', title: 'Host provider', cluster: 'reference',
        content: 'Provider content', rawContent: 'Provider content', emoji: 'Book',
        connections: [], source: { type: 'external', provider: 'custom' }, provider: 'custom'
      }], edges: [] }; }
    });`);
    const configRaw = 'providers:\n  - type: custom\n    module: ./providers/custom.mjs\n';
    writeFileSync(join(root, 'content', 'config.yaml'), configRaw);
    if (withManifest) {
      const manifest = await buildManifest(new FileSystemSource(root), { configRaw });
      mkdirSync(join(root, 'src', 'generated'), { recursive: true });
      writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));
    }
    const snapshot = await buildBriefSnapshot(root);
    expect(snapshot.graph.nodes.find(node => node.id === 'custom-node')?.title).toBe('Host provider');
  });

  it('finds configuration in an explicitly selected content directory', async () => {
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'docs', 'config.yml'), 'source:\n  owner: acme\n  repo: handbook\n');
    writeFileSync(join(root, 'docs', 'guide.md'), '---\nid: custom-guide\ntitle: Custom guide\n---\n\nGuide.\n');
    const snapshot = await buildBriefSnapshot(root, undefined, 'docs');
    expect(snapshot.graph.nodes.some(node => node.id === 'custom-guide')).toBe(true);
    expect(snapshot.repository).toEqual({ owner: 'acme', repo: 'handbook' });
    expect((await buildBriefSnapshot(root, undefined, join(root, 'docs'))).graph.nodes.some(node => node.id === 'custom-guide')).toBe(true);
    await expect(buildBriefSnapshot(root, undefined, '../outside')).rejects.toThrow(/content path.*outside/i);
  });

  it('uses manifest metadata as the graph repository identity unless explicitly overridden', async () => {
    const manifest = await buildManifest(new FileSystemSource(root));
    manifest.repoMetadata = {
      name: 'host-repo', description: '', html_url: '', homepage: '', default_branch: 'main',
      stargazers_count: 0, forks_count: 0, private: false, topics: [],
      primary_language: '', languages: [], owner: { login: 'host-owner', avatar_url: '' },
    };
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    const path = join(root, 'src', 'generated', 'repo-manifest.json');
    writeFileSync(path, JSON.stringify(manifest));
    let snapshot = await buildBriefSnapshot(root);
    expect(snapshot.graph.nodes.find(node => node.id === 'repo-root')?.title).toContain('host-repo');
    expect(snapshot.repository).toEqual({ owner: 'host-owner', repo: 'host-repo' });
    manifest.configRaw = 'source:\n  owner: configured-owner\n  repo: configured-repo\n';
    writeFileSync(path, JSON.stringify(manifest));
    snapshot = await buildBriefSnapshot(root);
    expect(snapshot.graph.nodes.find(node => node.id === 'repo-root')?.title).toContain('configured-repo');
    expect(snapshot.repository).toEqual({ owner: 'configured-owner', repo: 'configured-repo' });
  });

  it('applies logical path mappings while excluding the duplicate generated artifact', async () => {
    const manifest = await buildManifest(new FileSystemSource(root));
    manifest.configRaw = 'pathMappings:\n  - from: packages/template-atlas/src\n    to: src\n';
    manifest.tree.push(
      { path: 'src', type: 'tree' },
      { path: 'src/generated', type: 'tree' },
      { path: 'src/generated/repo-manifest.json', type: 'blob' },
      { path: 'packages/template-atlas/src', type: 'tree' },
      { path: 'packages/template-atlas/src/App.tsx', type: 'blob' },
      { path: 'packages/template-atlas/src/generated/repo-manifest.json', type: 'blob' },
    );
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));
    const snapshot = await buildBriefSnapshot(root);
    expect(snapshot.graph.nodes.find(node => node.id === 'file-src/App.tsx')?.source)
      .toMatchObject({ path: 'packages/template-atlas/src/App.tsx' });
    manifest.tree.push({ path: 'src/Other.tsx', type: 'blob' });
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));
    await expect(buildBriefSnapshot(root)).rejects.toThrow(/pathMappings collision/);
  });
});
