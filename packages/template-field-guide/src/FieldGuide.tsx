import { useEffect, useState } from 'react';
import { App } from './App';
import { loadGuideGraph } from './engine';
import type { GuideState } from './guide';

export function FieldGuide() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<GuideState>({ status: 'loading' });
  const [reloadOnRetry, setReloadOnRetry] = useState(false);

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
        setReloadOnRetry(
          error instanceof TypeError &&
          /dynamically imported module|module script.*failed/i.test(error.message),
        );
        setState({ status: 'error', message });
      });

    return () => {
      active = false;
    };
  }, [attempt]);

  const retry = () => {
    if (reloadOnRetry) {
      window.location.reload();
      return;
    }
    setState({ status: 'loading' });
    setAttempt(value => value + 1);
  };

  return <App state={state} onRetry={retry} />;
}
