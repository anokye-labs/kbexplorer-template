import type { KBGraph, KBNode } from '@anokye-labs/kbexplorer-core';

function node(
  id: string,
  title: string,
  source: KBNode['source'],
  rawContent: string,
  cluster: string,
): KBNode {
  return {
    id,
    title,
    cluster,
    content: rawContent,
    rawContent,
    connections: [],
    source,
  };
}

export const demoGraph: KBGraph = {
  nodes: [
    node(
      'repo:anokye-labs/kbexplorer-template',
      'kbexplorer-template',
      { type: 'repository', owner: 'anokye-labs', repo: 'kbexplorer-template' },
      'Interactive knowledge-base explorer and its template workspaces.',
      'repository',
    ),
    node(
      'file:README.md',
      'Repository overview',
      { type: 'readme' },
      'The project presents knowledge as an interactive, explorable graph.',
      'documentation',
    ),
    node(
      'file:content/style-system.md',
      'Style System',
      { type: 'file', path: 'content/style-system.md' },
      'Responsive layout adapts the overview, reading, and graph views across desktop, tablet, and mobile. Layout dimensions use viewport units, percentages, or design tokens.',
      'documentation',
    ),
    node(
      'issue:553',
      'Define multi-template web experience',
      { type: 'issue', number: 553, state: 'open', labels: ['epic'] },
      'Define three distinct web experiences while preserving Engine ownership of graph construction and domain behavior.',
      'planning',
    ),
    node(
      'issue:554',
      'Define three web template experience briefs',
      { type: 'issue', number: 554, state: 'open', labels: ['feature'] },
      'Approve clear product directions, shared journeys, and measurable acceptance criteria for three web templates.',
      'planning',
    ),
    node(
      'issue:58',
      'Cluster group collapse — collapse cluster into summary node',
      { type: 'issue', number: 58, state: 'closed', labels: ['feature', 'ux'] },
      'Clusters with many nodes crowd the graph. Collapse a cluster to a summary node, then expand it to return to the full detail.',
      'feature',
    ),
    node(
      'pr:65',
      'chore(deps-dev): Bump eslint from 9.39.4 to 10.2.0',
      { type: 'pull_request', number: 65, state: 'open' },
      'Dependency update for the repository toolchain.',
      'delivery',
    ),
  ],
  edges: [
    {
      from: 'repo:anokye-labs/kbexplorer-template',
      to: 'file:README.md',
      type: 'reads',
      description: 'Reads',
      source: 'inferred',
      weight: 1,
    },
    {
      from: 'repo:anokye-labs/kbexplorer-template',
      to: 'file:content/style-system.md',
      type: 'contains',
      description: 'Contains',
      source: 'inferred',
      weight: 1,
    },
    {
      from: 'repo:anokye-labs/kbexplorer-template',
      to: 'issue:553',
      type: 'has_issue',
      description: 'Has issue',
      source: 'inferred',
      weight: 1,
    },
    {
      from: 'issue:553',
      to: 'issue:554',
      type: 'blocks',
      description: 'Blocks',
      source: 'frontmatter',
      weight: 1,
    },
    {
      from: 'file:content/style-system.md',
      to: 'pr:65',
      type: 'related',
      description: 'Related',
      source: 'inferred',
      weight: 1,
    },
  ],
  clusters: [
    { id: 'repository', name: 'Repository', color: '#35634f' },
    { id: 'documentation', name: 'Documentation', color: '#8a6c38' },
    { id: 'planning', name: 'Planning', color: '#a44f35' },
    { id: 'feature', name: 'Feature', color: '#6f7755' },
    { id: 'delivery', name: 'Delivery', color: '#6f6174' },
  ],
  related: {
    'repo:anokye-labs/kbexplorer-template': ['file:README.md', 'file:content/style-system.md', 'issue:553'],
    'file:README.md': ['repo:anokye-labs/kbexplorer-template'],
    'file:content/style-system.md': ['repo:anokye-labs/kbexplorer-template', 'pr:65'],
    'issue:553': ['repo:anokye-labs/kbexplorer-template', 'issue:554'],
    'issue:554': ['issue:553'],
    'issue:58': [],
    'pr:65': ['file:content/style-system.md'],
  },
};
