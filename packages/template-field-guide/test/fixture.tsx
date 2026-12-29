import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { KBGraph, KBNode } from '@anokye-labs/kbexplorer-core';
import { App } from '../src/App';
import '../src/style.css';

const topic = (id: string, title: string, cluster: string): KBNode => ({
  id, title, cluster, content: '', rawContent: `Supporting material for ${title}.`,
  source: { type: 'authored', file: `${id}.md` }, connections: [],
});
const introduction = topic('intro', 'Introduction', 'start');
const setup = topic('setup', 'Set up', 'start');
const concept = topic('concept', 'A concept', 'deeper');
const graph: KBGraph = {
  nodes: [introduction, setup, concept],
  edges: [],
  clusters: [
    { id: 'start', name: 'Start here', color: '#124f42' },
    { id: 'deeper', name: 'Go deeper', color: '#805029' },
  ],
  related: { intro: ['concept'] },
};

export function Fixture() {
  const [scenario, setScenario] = useState(new URLSearchParams(location.search).get('state') ?? 'ready');
  if (scenario === 'error') {
    return <App state={{ status: 'error', message: 'Could not load the guide.' }} onRetry={() => setScenario('ready')} />;
  }
  if (scenario === 'loading') return <App state={{ status: 'loading' }} />;
  return <App state={{ status: 'ready', graph, ...(scenario === 'empty' ? { chapters: [] } : {}) }} onRetry={() => setScenario('ready')} />;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
