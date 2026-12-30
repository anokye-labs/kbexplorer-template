import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { KBNode } from '@anokye-labs/kbexplorer-core';
import { App } from '../src/App';
import { buildGuideChapters, findChapter, filterChapters, relatedNodes, relatedNodesWithContext, supportingNodes, topicContextNode, topicText } from '../src/guide';

const node = (id: string, title: string, cluster = 'learning'): KBNode => ({
  id,
  title,
  cluster,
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
  it('groups graph clusters into chapters without dropping unlisted clusters', () => {
    const mapped = buildGuideChapters({
      ...graph,
      clusters: [
        { id: 'deeper', name: 'Go deeper', color: '#000' },
        { id: 'start', name: 'Start here', color: '#000' },
      ],
      nodes: [
        node('concept', 'A concept', 'deeper'),
        node('intro', 'Introduction', 'start'),
        node('setup', 'Set up', 'start'),
        node('orphan', 'Unlisted topic', 'unlisted'),
      ],
    });

    expect(mapped.map(chapter => chapter.id)).toEqual(['deeper', 'start', 'unlisted']);
    expect(mapped.map(chapter => chapter.nodes.map(item => item.id))).toEqual([
      ['concept'],
      ['intro', 'setup'],
      ['orphan'],
    ]);
    expect(buildGuideChapters({ nodes: [], edges: [], clusters: [], related: {} })).toEqual([]);
  });

  it('omits repository metadata from chapters so an empty repository has an empty state', () => {
    const repository = {
      ...node('repo-meta', 'Repository'),
      source: { type: 'repository' as const, owner: 'example', repo: 'empty' },
    };
    expect(buildGuideChapters({
      ...graph,
      nodes: [repository],
      clusters: [{ id: 'learning', name: 'Learning', color: '#000' }],
    })).toEqual([]);
  });

  it('uses the public parent relation to expose supporting evidence', () => {
    const concept = { ...node('concept', 'A concept'), nodeType: 'parent' as const };
    const evidence = { ...node('problem', 'Problem'), parent: concept.id, nodeType: 'section' as const };
    expect(supportingNodes({ ...graph, nodes: [concept, evidence] }, concept.id)).toEqual([evidence]);
  });

  it('inherits parent context only for section nodes', () => {
    const parent = node('parent', 'Parent');
    const issue = { ...node('issue-10', 'Issue'), parent: parent.id };
    const section = { ...node('section', 'Section'), parent: issue.id, nodeType: 'section' as const };
    const graphWithHierarchy = { ...graph, nodes: [parent, issue, section] };

    expect(topicContextNode(graphWithHierarchy, issue)).toBe(issue);
    expect(topicContextNode(graphWithHierarchy, section)).toBe(issue);
  });

  it('finds the chapter containing a related node without losing the current chapter for unknown nodes', () => {
    expect(findChapter(chapters, 'concept', 'start')).toBe('deeper');
    expect(findChapter(chapters, 'outside', 'start')).toBe('start');
  });

  it('filters visible chapter topics by title and leaves the path unchanged for an empty query', () => {
    expect(filterChapters(chapters, '  INTRO  ')[0].nodes.map(item => item.id)).toEqual(['intro']);
    expect(filterChapters(chapters, 'unknown')).toEqual([]);
    expect(filterChapters(chapters, ' ')).toEqual(chapters);
  });

  it('finds topics by body text and issue reference', () => {
    const issue: KBNode = {
      ...node('issue-58', 'Layout', 'start'),
      rawContent: 'Improve responsive layout.',
      source: { type: 'issue', number: 58, state: 'open', labels: [] },
    };
    const issueChapters = [{ id: 'start', title: 'Start', description: '', nodes: [issue] }];
    expect(filterChapters(issueChapters, 'responsive layout')[0].nodes).toEqual([issue]);
    expect(filterChapters(issueChapters, '#58')[0].nodes).toEqual([issue]);
  });

  it('uses only Engine-provided related suggestions in their supplied order', () => {
    const edge = (from: string, to: string) => ({
      from, to, type: 'related' as const, description: '', source: 'inferred' as const, weight: 1,
    });
    const result = relatedNodes({
      ...graph,
      related: { intro: ['concept', 'intro', 'missing'] },
      edges: [edge('intro', 'setup'), edge('concept', 'intro'), edge('setup', 'intro'), edge('intro', 'missing')],
    }, 'intro');
    expect(result.map(item => item.id)).toEqual(['concept']);
  });

  it('uses selected-node suggestions before inherited context and excludes containment duplicates', () => {
    const repository = node('repo-meta', 'Repository');
    const issue = { ...node('issue-10', 'Issue'), parent: repository.id };
    const evidence = { ...node('problem', 'Problem'), parent: issue.id };
    const issueDoc = node('issue-doc', 'Issue document');
    const sharedDoc = node('shared-doc', 'Shared document');
    const repositoryDoc = node('repo-doc', 'Repository document');
    const graphWithRelations = {
      ...graph,
      nodes: [repository, issue, evidence, issueDoc, sharedDoc, repositoryDoc],
      related: {
        [issue.id]: [issueDoc.id, sharedDoc.id, evidence.id, issue.id, repository.id],
        [repository.id]: [repositoryDoc.id, sharedDoc.id, issue.id, repository.id],
      },
    };

    expect(relatedNodesWithContext(graphWithRelations, issue.id, repository.id))
      .toEqual([issueDoc, sharedDoc, repositoryDoc]);
    expect(supportingNodes(graphWithRelations, issue.id)).toEqual([evidence]);
  });

  it('uses structured source text when Markdown is absent', () => {
    const item = { ...node('person', 'Person'), rawContent: '', sourceFile: { path: 'person.yaml', raw: 'name: Ada', format: 'yaml' as const } };
    expect(topicText(item)).toBe('name: Ada');
    expect(topicText({ ...item, sourceFile: undefined, data: { name: 'Ada' } })).toContain('"name": "Ada"');
    expect(topicText({ ...item, sourceFile: undefined })).toBe('No text is available for this topic.');
  });

  it('searches structured topic text displayed by the reader', () => {
    const person = {
      ...node('ada', 'Ada Lovelace'),
      rawContent: '',
      data: { '@type': 'person', name: 'Ada Lovelace' },
    };
    expect(filterChapters([{ ...chapters[0], nodes: [person] }], 'person')[0].nodes).toEqual([person]);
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
    expect(markup).not.toContain('Chapter 1 of');
    expect(markup).toContain('Find a topic');
  });
});
