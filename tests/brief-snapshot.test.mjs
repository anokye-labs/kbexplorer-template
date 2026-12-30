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
    const graph = await buildBriefSnapshot(root);
    expect(graph.nodes.some(node => node.title === 'Host overview')).toBe(true);
  });

  it('uses the host manifest and its work items rather than a live API', async () => {
    const manifest = await buildManifest(new FileSystemSource(root));
    const fixture = JSON.parse(readFileSync(resolve('tests/golden/fixtures/remote-api.json'), 'utf8'));
    manifest.issues = fixture.issues.filter(issue => issue.number === 58);
    mkdirSync(join(root, 'src', 'generated'), { recursive: true });
    writeFileSync(join(root, 'src', 'generated', 'repo-manifest.json'), JSON.stringify(manifest));

    const graph = await buildBriefSnapshot(root);
    expect(graph.nodes.some(node => node.title === 'Host overview')).toBe(true);
    expect(graph.nodes.some(node => node.source.type === 'issue' && node.source.number === 58)).toBe(true);
  });
});
