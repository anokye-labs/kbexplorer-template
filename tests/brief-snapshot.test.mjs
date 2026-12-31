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
    expect(snapshot.repository).toEqual({ owner: 'host-owner', repo: 'host-repo' });
  });

  it('uses configured source identity if the manifest has no repository metadata', async () => {
    const manifest = await buildManifest(new FileSystemSource(root));
    manifest.configRaw = 'source:\n  owner: configured-owner\n  repo: configured-repo\n';
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));
    const snapshot = await buildBriefSnapshot(root);
    expect(snapshot.repository).toEqual({ owner: 'configured-owner', repo: 'configured-repo' });
  });
});
