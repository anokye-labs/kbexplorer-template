import type { EngineEnv } from '@anokye-labs/kbexplorer-engine/browser';
import type { KBConfig, KBGraph } from '@anokye-labs/kbexplorer-core';

/** A rejected code import, identified by where it failed rather than by browser-specific wording. */
export class ModuleLoadError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : 'Part of the guide failed to load.', { cause });
    this.name = 'ModuleLoadError';
  }
}

export class StaleSnapshotError extends Error {
  constructor() {
    super('Guide content is no longer available. Reload the page to try again.');
    this.name = 'StaleSnapshotError';
  }
}

export async function reloadAfterModuleFailure(): Promise<void> {
  // WebKit keeps a failed module response across reloads unless it is re-fetched first.
  // The time limit (headers and body) ensures a stalled request cannot prevent the reload.
  const preloads = document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]');
  await Promise.allSettled(Array.from(preloads, async link => {
    const response = await fetch(link.href, { cache: 'reload', signal: AbortSignal.timeout(10_000) });
    await response.arrayBuffer();
  }));
  window.location.reload();
}

export function createRetryableLoader<T>(loader: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  const load = () => {
    if (pending) return pending;

    const attempt = loader().catch((error: unknown) => {
      throw new ModuleLoadError(error);
    });
    pending = attempt;
    void attempt.catch(() => {
      if (pending === attempt) pending = undefined;
    });
    return attempt;
  };

  if (!import.meta.env.VITE_FIELD_GUIDE_SNAPSHOT) void load();
  return load;
}

const loadBrowserEngine = createRetryableLoader(() =>
  import('@anokye-labs/kbexplorer-engine/browser'),
);

async function loadBundledGraph(fileName: string): Promise<KBGraph> {
  const response = await fetch(`${import.meta.env.BASE_URL}${fileName}`);
  if (response.status === 404) throw new StaleSnapshotError();
  if (!response.ok) throw new Error(`Guide content could not be downloaded (HTTP ${response.status}).`);
  return await response.json() as KBGraph;
}

function createConfig(defaultConfig: KBConfig): KBConfig {
  const contentPath = import.meta.env.VITE_KB_PATH;
  return {
    ...defaultConfig,
    source: {
      ...defaultConfig.source,
      owner: import.meta.env.VITE_KB_OWNER?.trim() || defaultConfig.source.owner,
      repo: import.meta.env.VITE_KB_REPO?.trim() || defaultConfig.source.repo,
      branch: import.meta.env.VITE_KB_BRANCH?.trim() || defaultConfig.source.branch,
      ...(contentPath === undefined
        ? {}
        : { path: contentPath.trim() || undefined }),
    },
  };
}

function createEngineEnv(): EngineEnv {
  const apiBase = import.meta.env.VITE_GH_API_BASE?.trim();
  return apiBase ? { VITE_GH_API_BASE: apiBase } : {};
}

export async function loadGuideGraph(): Promise<KBGraph> {
  // Built with content: serve it without touching the GitHub API or its rate limit.
  const bundled = import.meta.env.VITE_FIELD_GUIDE_SNAPSHOT;
  if (bundled) return loadBundledGraph(bundled);

  const { DEFAULT_CONFIG, GitHubApiSource, loadKnowledgeBase } = await loadBrowserEngine();
  const config = createConfig(DEFAULT_CONFIG);
  const env = createEngineEnv();
  const source = new GitHubApiSource(config.source, 'standard', env);
  const [resolvedConfig, repoData] = await Promise.all([
    source.resolveConfig(),
    source.getRepoData(),
  ]);
  const hasRepositoryData = repoData.repoMetadata || repoData.readme != null ||
    repoData.tree?.length || repoData.issues?.length || repoData.pullRequests?.length ||
    repoData.branches?.length || repoData.releases?.length || repoData.commits?.length ||
    Object.keys(repoData.authoredContent ?? {}).length || Object.keys(repoData.structuralFiles ?? {}).length ||
    repoData.nodemapRaw != null || repoData.structuredNodeMapRaw != null || repoData.contentModel != null;
  if (!hasRepositoryData) {
    throw new Error(`Repository metadata could not be loaded for ${config.source.owner}/${config.source.repo}. Check the repository settings and access.`);
  }
  const { graph } = await loadKnowledgeBase(source, resolvedConfig, env);
  return graph;
}
