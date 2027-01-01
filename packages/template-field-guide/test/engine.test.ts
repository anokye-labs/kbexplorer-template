import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KBGraph } from '@anokye-labs/kbexplorer-core';

const engine = vi.hoisted(() => ({
  DEFAULT_CONFIG: {
    source: { owner: 'default-owner', repo: 'default-repo', branch: 'main', path: 'content' },
  },
  source: {
    resolveConfig: vi.fn(),
    getRepoData: vi.fn(),
  },
  GitHubApiSource: vi.fn(),
  loadKnowledgeBase: vi.fn(),
}));

vi.mock('@anokye-labs/kbexplorer-engine/browser', () => ({
  DEFAULT_CONFIG: engine.DEFAULT_CONFIG,
  GitHubApiSource: engine.GitHubApiSource,
  loadKnowledgeBase: engine.loadKnowledgeBase,
}));

import { createRetryableLoader, loadGuideGraph, ModuleLoadError, StaleSnapshotError } from '../src/engine';

describe('Field Guide Engine adapter', () => {
  const graph: KBGraph = { nodes: [], edges: [], clusters: [], related: {} };
  const resolvedConfig = {
    ...engine.DEFAULT_CONFIG,
    source: { owner: 'guide-org', repo: 'guide-repo', branch: 'main', path: 'content' },
    providers: { authored: { enabled: true } },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VITE_KB_OWNER', 'guide-org');
    vi.stubEnv('VITE_KB_REPO', 'guide-repo');
    vi.stubEnv('VITE_KB_BRANCH', 'guide-branch');
    vi.stubEnv('VITE_KB_PATH', '');
    vi.stubEnv('VITE_GH_API_BASE', 'https://api.example.test');
    engine.GitHubApiSource.mockImplementation(function () { return engine.source; });
    engine.source.resolveConfig.mockResolvedValue(resolvedConfig);
    engine.source.getRepoData.mockResolvedValue({ repoMetadata: { name: 'Guide repo' } });
    engine.loadKnowledgeBase.mockResolvedValue({ graph, config: resolvedConfig });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('retries a failed browser-module preload on the next load attempt', async () => {
    const importModule = vi.fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('Transient chunk load failure'))
      .mockResolvedValueOnce('browser engine');
    const loadModule = createRetryableLoader(importModule);
    const failedPreload = loadModule();

    await Promise.resolve();
    await expect(failedPreload).rejects.toThrow('Transient chunk load failure');
    // Classified by origin, whatever the browser calls the failure.
    await expect(failedPreload).rejects.toBeInstanceOf(ModuleLoadError);
    await expect(loadModule()).resolves.toBe('browser engine');
    expect(importModule).toHaveBeenCalledTimes(2);
  });

  it('uses repository-resolved config and accepts a valid empty graph', async () => {
    await expect(loadGuideGraph()).resolves.toBe(graph);

    expect(engine.GitHubApiSource).toHaveBeenCalledWith(
      { owner: 'guide-org', repo: 'guide-repo', branch: 'guide-branch', path: undefined },
      'standard',
      { VITE_GH_API_BASE: 'https://api.example.test' },
    );
    expect(engine.source.resolveConfig).toHaveBeenCalledOnce();
    expect(engine.source.getRepoData).toHaveBeenCalledOnce();
    expect(engine.loadKnowledgeBase).toHaveBeenCalledWith(
      engine.source,
      resolvedConfig,
      { VITE_GH_API_BASE: 'https://api.example.test' },
    );
  });

  it('serves bundled content without calling the GitHub API', async () => {
    vi.stubEnv('VITE_FIELD_GUIDE_SNAPSHOT', 'assets/snapshot.json');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(graph)));
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadGuideGraph()).resolves.toEqual(graph);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/assets/snapshot.json');
    expect(engine.GitHubApiSource).not.toHaveBeenCalled();
  });

  it('classifies a missing snapshot separately from transient download errors', async () => {
    vi.stubEnv('VITE_FIELD_GUIDE_SNAPSHOT', 'assets/snapshot.json');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadGuideGraph()).rejects.toBeInstanceOf(StaleSnapshotError);
    await expect(loadGuideGraph()).rejects.toThrow('HTTP 503');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects unavailable repository metadata instead of accepting an empty graph', async () => {
    engine.source.getRepoData.mockResolvedValue({ repoMetadata: null });

    await expect(loadGuideGraph()).rejects.toThrow(/repository metadata/i);
    expect(engine.loadKnowledgeBase).not.toHaveBeenCalled();
  });

  it('accepts repository content when optional metadata is unavailable', async () => {
    engine.source.getRepoData.mockResolvedValue({ repoMetadata: null, readme: 'Repository introduction' });
    await expect(loadGuideGraph()).resolves.toBe(graph);
  });
});
