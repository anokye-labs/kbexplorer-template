/**
 * Phase 0 / T0.1 — golden snapshot of the local-mode KBGraph.
 *
 * Builds the KBGraph via the local loader's pure builder
 * (`buildKnowledgeBaseFromManifest`) fed a committed manifest fixture
 * (`fixtures/manifest.json`) — the same transform the app runs with
 * `VITE_KB_LOCAL=true`, minus the ambient/gitignored generated manifest so the
 * snapshot is hermetic and stable in CI. Serializes deterministically and
 * diffs byte-for-byte against the committed golden fixture under `tests/golden/`.
 *
 * This is a guardrail, not a refactor: any change that alters the produced
 * graph must regenerate the fixture (`npm run golden:update`) so the diff is
 * visible in review. The determinism check below proves two builds of the same
 * inputs serialize to identical bytes.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  buildConfigFromManifest,
  buildKnowledgeBaseFromManifest,
  type RepoManifest,
} from '../../packages/template-atlas/src/engine/local-loader';
import { normalizeGoldenText, serializeGraph } from './serialize';
import { installWikipediaFetchMock } from './wikipedia-mock';

const here = dirname(fileURLToPath(import.meta.url));
const GOLDEN = join(here, 'local-graph.golden.json');
const MANIFEST = join(here, 'fixtures', 'manifest.json');
const UPDATE = process.env.UPDATE_GOLDEN === '1';

function loadManifestFixture(): RepoManifest {
  return JSON.parse(readFileSync(MANIFEST, 'utf8')) as RepoManifest;
}

async function buildLocalGraph() {
  const manifest = loadManifestFixture();
  const config = buildConfigFromManifest(manifest);
  return buildKnowledgeBaseFromManifest(manifest, config);
}

describe('golden: local-mode KBGraph', () => {
  beforeEach(() => {
    installWikipediaFetchMock();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('serializes byte-for-byte identical to the committed golden fixture', async () => {
    const { graph } = await buildLocalGraph();
    const serialized = serializeGraph(graph);
    if (UPDATE) {
      writeFileSync(GOLDEN, serialized);
    }
    const golden = normalizeGoldenText(readFileSync(GOLDEN, 'utf8'));
    expect(serialized).toBe(golden);
  });

  it('is deterministic: two builds produce identical bytes', async () => {
    const [a, b] = await Promise.all([
      buildLocalGraph(),
      buildLocalGraph(),
    ]);
    expect(serializeGraph(a.graph)).toBe(serializeGraph(b.graph));
  });

  it('links structural files to the repository from an augmented manifest', async () => {
    const manifest = loadManifestFixture();
    manifest.structuralFiles = {
      '.github/workflows/check.yml': 'name: Check\non: push\njobs: {}\n',
      '.github/dependabot.yml': 'version: 2\nupdates: []\n',
    };
    const { graph } = await buildKnowledgeBaseFromManifest(manifest, buildConfigFromManifest(manifest));

    expect(graph.nodes.some(node => node.id === 'repo-meta')).toBe(true);
    for (const id of ['gh-workflow-check-yml', 'gh-dependabot-dependabot-yml']) {
      const node = graph.nodes.find(candidate => candidate.id === id);
      expect(node?.connections).toEqual(expect.arrayContaining([
        expect.objectContaining({ to: 'repo-meta', relation: 'structural' }),
      ]));
    }
  });
});
