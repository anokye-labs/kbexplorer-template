import type { EngineEnv } from '@anokye-labs/kbexplorer-engine/browser';
import type { KBConfig, KBGraph } from '@anokye-labs/kbexplorer-core';

export function createRetryableLoader<T>(loader: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  const load = () => {
    if (pending) return pending;

    const attempt = loader();
    pending = attempt;
    void attempt.catch(() => {
      if (pending === attempt) pending = undefined;
    });
    return attempt;
  };

  void load();
  return load;
}

const loadBrowserEngine = createRetryableLoader(() =>
  import('@anokye-labs/kbexplorer-engine/browser'),
);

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
