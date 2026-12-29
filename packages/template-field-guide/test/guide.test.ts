import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { KBNode } from '@anokye-labs/kbexplorer-core';
import { App } from '../src/App';
import { findChapter, filterChapters } from '../src/guide';

const node = (id: string, title: string): KBNode => ({
  id,
  title,
  cluster: 'learning',
  content: '',
  rawContent: `Read about ${title}.`,
  source: { type: 'authored', file: `${id}.md` },
  connections: [],
});

const chapters = [
  { id: 'start', title: 'Start here', description: 'Learn the basics', nodes: [node('intro', 'Introduction'), node('setup', 'Set up')] },
  { id: 'deeper', title: 'Go deeper', description: 'Explore concepts', nodes: [node('concept', 'A concept')] },
];
const graph = { nodes: chapters.flatMap(chapter => chapter.nodes), edges: [], clusters: [], related: {} };

describe('Field Guide presentation', () => {
  it('finds the chapter containing a related node without losing the current chapter for unknown nodes', () => {
    expect(findChapter(chapters, 'concept', 'start')).toBe('deeper');
    expect(findChapter(chapters, 'outside', 'start')).toBe('start');
  });

  it('filters visible chapter topics by title and leaves the path unchanged for an empty query', () => {
    expect(filterChapters(chapters, '  INTRO  ')[0].nodes.map(item => item.id)).toEqual(['intro']);
    expect(filterChapters(chapters, 'unknown')).toEqual([]);
    expect(filterChapters(chapters, ' ')).toEqual(chapters);
  });

  it('makes the missing integration explicit instead of displaying invented knowledge', () => {
    const markup = renderToStaticMarkup(createElement(App));
    expect(markup).toContain('not connected');
    expect(markup).not.toContain('Introduction');
  });

  it('renders distinct loading, empty and recoverable error states', () => {
    expect(renderToStaticMarkup(createElement(App, { state: { status: 'loading' } }))).toContain('Loading');
    expect(renderToStaticMarkup(createElement(App, { state: { status: 'ready', chapters: [], graph } }))).toContain('No chapters');
    const error = renderToStaticMarkup(createElement(App, {
      state: { status: 'error', message: 'Please try again.' },
      onRetry: () => {},
    }));
    expect(error).toContain('Please try again.');
    expect(error).toContain('Try again');
  });

  it('renders a guided path using supplied nodes', () => {
    const markup = renderToStaticMarkup(createElement(App, { state: { status: 'ready', chapters, graph } }));
    expect(markup).toContain('Start here');
    expect(markup).toContain('Introduction');
    expect(markup).toContain('Find a topic');
  });
});
