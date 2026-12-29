import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { KBGraph, KBNode } from '@anokye-labs/kbexplorer-core';
import { App } from '../src/App';
import '../src/style.css';

const topic = (id: string, title: string): KBNode => ({
  id, title, cluster: 'test', content: '', rawContent: `Supporting material for ${title}.`,
  source: { type: 'authored', file: `${id}.md` }, connections: [],
});
const introduction = topic('intro', 'Introduction');
const setup = topic('setup', 'Set up');
const concept = topic('concept', 'A concept');
const graph: KBGraph = {
  nodes: [introduction, setup, concept],
  edges: [],
  clusters: [],
  related: { intro: ['concept'] },
};
const chapters = [
  { id: 'start', title: 'Start here', description: 'Learn the basics', nodes: [introduction, setup] },
  { id: 'deeper', title: 'Go deeper', description: 'Explore concepts', nodes: [concept] },
];

export function Fixture() {
  const [scenario, setScenario] = useState(new URLSearchParams(location.search).get('state') ?? 'ready');
  if (scenario === 'error') {
    return <App state={{ status: 'error', message: 'Could not load the guide.' }} onRetry={() => setScenario('ready')} />;
  }
  if (scenario === 'loading') return <App state={{ status: 'loading' }} />;
  return <App state={{ status: 'ready', graph, chapters: scenario === 'empty' ? [] : chapters }} onRetry={() => setScenario('ready')} />;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
