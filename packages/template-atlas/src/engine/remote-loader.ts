/**
 * Remote content loader for kbexplorer.
 *
 * Thin entrypoint over the unified loader (Phase 4 / F4 #318): constructs a
 * {@link GitHubApiSource} for the requested resolution preset and delegates to
 * `loadKnowledgeBase`. All fetch logic now lives on the source.
 *
 * Resolution presets control how much data the source fetches:
 * - summary: issues + README (fast, minimal API usage)
 * - standard: issues + PRs + README + tree + authored content
 * - full: standard + commits
 */
import type { KBGraph, KBConfig, SourceConfig } from '../types'
import { DEFAULT_CONFIG } from '../types'
import { GitHubApiSource, fetchTree, type ResolutionPreset } from '@anokye-labs/kbexplorer-engine/sources'
import { loadKnowledgeBase } from './loader'
import type { EngineEnv } from '@anokye-labs/kbexplorer-engine'
import { localStorageCacheStore } from '../api/github'
import { browserWasmLocateFile } from './store/browser-wasm'
import { applicablePathMappings, pathMappingsForConfig } from './path-mappings'

export type { ResolutionPreset }

/**
 * Load the knowledge base from live GitHub API data using the provider pipeline.
 */
export async function loadRemoteKnowledgeBase(
  sourceOverride?: SourceConfig,
  preset: ResolutionPreset = 'standard',
  env?: EngineEnv,
): Promise<{ graph: KBGraph; config: KBConfig; themeFileRaw: string | null }> {
  const source = sourceOverride ?? DEFAULT_CONFIG.source
  // The engine's GitHubApiSource is cache-free by default (slice 4/5 STEP B);
  // inject the template's localStorage-backed CacheStore adapter so the live
  // path preserves its pre-slice-4 caching behavior byte-for-byte.
  const ghSource = new GitHubApiSource(source, preset, env, localStorageCacheStore)
  const [config, themeFileRaw] = await Promise.all([
    ghSource.resolveConfig(),
    ghSource.resolveThemeFileRaw(),
  ])
  let pathMappings = pathMappingsForConfig(config)
  if (pathMappings.some(mapping => mapping.to === 'public')) {
    // `summary` stays tree-free; without a tree a host overlay cannot be ruled out, so drop `public`.
    const tree = preset === 'summary'
      ? undefined
      : await fetchTree(source, undefined, env, localStorageCacheStore).catch((error: unknown) => {
          console.warn('[kbexplorer] Repository tree unavailable; loading without the `public` path mapping.', error)
          return undefined
        })
    pathMappings = tree
      ? applicablePathMappings(pathMappings, tree)
      : pathMappings.filter(mapping => mapping.to !== 'public')
  }
  const result = await loadKnowledgeBase(
    ghSource,
    config,
    env,
    {
      ...(typeof env?.BASE_URL === 'string' ? { importBaseUrl: env.BASE_URL } : {}),
      pathMappings,
      graphStore: { locateFile: browserWasmLocateFile },
    },
  )
  return { ...result, themeFileRaw: themeFileRaw ?? null }
}

