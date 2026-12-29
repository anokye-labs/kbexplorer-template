import { useEffect, useState } from 'react';
import type { EngineEnv } from '@anokye-labs/kbexplorer-engine/browser';
import type { KBGraph } from '@anokye-labs/kbexplorer-core';
import { App } from './App';
import { templateDescriptor } from './template';

declare const __KBX_ENGINE_ENV__: EngineEnv;

type LoadState =
  | { status: 'loading'; graph: null }
  | { status: 'ready'; graph: KBGraph }
  | { status: 'error'; graph: null; message: string };

export function BriefRuntime() {
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading', graph: null });

  useEffect(() => {
    let active = true;

    void import('@anokye-labs/kbexplorer-engine/browser')
      .then(({ DEFAULT_CONFIG, GitHubApiSource, loadKnowledgeBase }) => {
        const config = {
          ...DEFAULT_CONFIG,
          title: templateDescriptor.title,
          subtitle: 'Decision-ready repository readout',
          source: {
            owner: 'anokye-labs',
            repo: 'kbexplorer-template',
            branch: 'main',
          },
        };
        const source = new GitHubApiSource(config.source, 'summary', __KBX_ENGINE_ENV__);
        return loadKnowledgeBase(config, { source, env: __KBX_ENGINE_ENV__ });
      })
      .then(graph => {
        if (active) setLoadState({ status: 'ready', graph });
      })
      .catch(error => {
        if (!active) return;
        const detail = error instanceof Error ? error.message : String(error);
        setLoadState({
          status: 'error',
          graph: null,
          message: `The repository graph could not be loaded. ${detail}`,
        });
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <App
      graph={loadState.graph}
      status={loadState.status}
      errorMessage={loadState.status === 'error' ? loadState.message : undefined}
      onRetry={() => window.location.reload()}
    />
  );
}
