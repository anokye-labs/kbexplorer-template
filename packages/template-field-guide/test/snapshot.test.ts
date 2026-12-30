import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadSnapshot } from '../snapshot';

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
});
