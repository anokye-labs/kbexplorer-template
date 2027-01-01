import { useEffect, useState } from 'react';
import { App } from './App';
import { loadGuideGraph, ModuleLoadError, reloadAfterModuleFailure, StaleSnapshotError } from './engine';
import type { GuideState } from './guide';

export function FieldGuide() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<GuideState>({ status: 'loading' });
  const [recovery, setRecovery] = useState<'module' | 'snapshot' | 'retry'>('retry');

  useEffect(() => {
    let active = true;
    void loadGuideGraph()
      .then(graph => {
        if (active) setState({ status: 'ready', graph });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error && error.message
          ? error.message
          : 'An unexpected error prevented the guide from loading.';
        setRecovery(error instanceof ModuleLoadError ? 'module' : error instanceof StaleSnapshotError ? 'snapshot' : 'retry');
        setState({ status: 'error', message });
      });

    return () => {
      active = false;
    };
  }, [attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    if (recovery === 'module') {
      void reloadAfterModuleFailure();
      return;
    }
    if (recovery === 'snapshot') {
      window.location.reload();
      return;
    }
    setAttempt(value => value + 1);
  };

  return <App state={state} onRetry={retry} />;
}
