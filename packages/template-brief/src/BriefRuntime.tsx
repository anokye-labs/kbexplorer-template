import { useEffect, useState } from 'react';
import type { KBGraph } from '@anokye-labs/kbexplorer-core';
import { App } from './App';

type LoadState =
  | { status: 'loading'; graph: null }
  | { status: 'ready'; graph: KBGraph }
  | { status: 'error'; graph: null; message: string };

export function BriefRuntime() {
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading', graph: null });

  useEffect(() => {
    let active = true;

    void import('virtual:brief-snapshot')
      .then(({ default: graph }) => {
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
