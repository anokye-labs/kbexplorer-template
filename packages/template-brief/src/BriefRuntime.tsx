import { useEffect, useState } from 'react';
import type { KBGraph } from '@anokye-labs/kbexplorer-core';
import { App } from './App';
import type { BriefRepository } from './briefing-model';

type LoadState =
  | { status: 'loading'; graph: null }
  | { status: 'ready'; graph: KBGraph; repository: BriefRepository | null }
  | { status: 'error'; graph: null; message: string };

export function BriefRuntime() {
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading', graph: null });

  useEffect(() => {
    let active = true;

    void import('virtual:brief-snapshot')
      .then(({ default: snapshot }) => {
        if (active) setLoadState({ status: 'ready', ...snapshot });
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
      repository={loadState.status === 'ready' ? loadState.repository : null}
      status={loadState.status}
      errorMessage={loadState.status === 'error' ? loadState.message : undefined}
      onRetry={() => window.location.reload()}
    />
  );
}
