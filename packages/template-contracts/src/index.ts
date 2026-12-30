export type TemplateKey = 'atlas' | 'brief' | 'field-guide';

export interface TemplateDescriptor {
  key: TemplateKey;
  route: `/${string}`;
  title: string;
  summary: string;
}

export const TEMPLATE_KEYS: readonly TemplateKey[] = ['atlas', 'brief', 'field-guide'];

export type TemplateJourney =
  | 'open-and-orient'
  | 'find-by-keyword'
  | 'deep-dive'
  | 'move-between-related'
  | 'recover-cleanly';

export type TemplatePresentationState = 'loading' | 'ready' | 'empty' | 'validation-failure';

export interface TemplateFixtureNode {
  id: string;
  kind: 'repo' | 'file' | 'issue' | 'pr';
  title: string;
  path?: string;
  number?: number;
  state?: 'open' | 'closed';
  searchText?: string;
}

export interface TemplateFixtureEdge {
  from: string;
  to: string;
  type: 'reads' | 'contains' | 'has_issue' | 'blocks' | 'related';
}

export interface TemplateFixture {
  schemaVersion: 'kbx.template-fixture.v1';
  repo: {
    owner: string;
    name: string;
    nodeId: string;
  };
  nodes: TemplateFixtureNode[];
  edges: TemplateFixtureEdge[];
  search: {
    term: string;
    expectedMatch: string[];
  };
  states: Record<
    TemplatePresentationState,
    { scenario: string; expectedBehavior: string }
  >;
}

export const TEMPLATE_JOURNEYS: readonly TemplateJourney[] = [
  'open-and-orient',
  'find-by-keyword',
  'deep-dive',
  'move-between-related',
  'recover-cleanly',
];

export const TEMPLATE_PRESENTATION_STATES: readonly TemplatePresentationState[] = [
  'loading',
  'ready',
  'empty',
  'validation-failure',
];

export const CROSS_TEMPLATE_CONTRACT = {
  schemaVersion: 'kbx.template-contract.v1',
  fixtureSchemaVersion: 'kbx.template-fixture.v1',
  journeys: TEMPLATE_JOURNEYS,
  states: TEMPLATE_PRESENTATION_STATES,
  publishedSeams: [
    'registry-data',
    'provider-output',
    'manifest-object',
    'view-kit-primitives',
  ],
} as const;

export interface TemplateContractResult {
  valid: boolean;
  errors: string[];
}

export function findTemplateFixtureMatches(fixture: TemplateFixture, term: string): string[] {
  const normalized = term.trim().toLocaleLowerCase();
  if (!normalized) return [];
  return fixture.nodes
    .filter(node => {
      const searchable = [
        node.id,
        node.title,
        node.path ?? '',
        node.searchText ?? '',
      ].join(' ').toLocaleLowerCase();
      return searchable.includes(normalized);
    })
    .map(node => node.id);
}

export function validateTemplateDescriptor(descriptor: TemplateDescriptor): TemplateContractResult {
  const errors: string[] = [];
  if (!TEMPLATE_KEYS.includes(descriptor.key)) errors.push(`unsupported template key: ${descriptor.key}`);
  if (!descriptor.route.startsWith('/')) errors.push(`route must start with /: ${descriptor.route}`);
  if (!descriptor.title.trim()) errors.push('title must not be empty');
  if (!descriptor.summary.trim()) errors.push('summary must not be empty');
  if (descriptor.route !== `/${descriptor.key}`) {
    errors.push(`route ${descriptor.route} must match template key ${descriptor.key}`);
  }
  return { valid: errors.length === 0, errors };
}

export function validateTemplateFixture(fixture: TemplateFixture): TemplateContractResult {
  const errors: string[] = [];
  if (fixture.schemaVersion !== 'kbx.template-fixture.v1') {
    errors.push(`unsupported fixture schema: ${fixture.schemaVersion}`);
  }
  if (!fixture.repo.owner || !fixture.repo.name || !fixture.repo.nodeId) {
    errors.push('fixture repository identity is incomplete');
  }
  if (fixture.nodes.length === 0) errors.push('fixture must contain at least one node');
  if (fixture.edges.length === 0) errors.push('fixture must contain at least one edge');

  const nodeIds = new Set(fixture.nodes.map(node => node.id));
  if (nodeIds.size !== fixture.nodes.length) errors.push('fixture node ids must be unique');
  for (const edge of fixture.edges) {
    if (!nodeIds.has(edge.from)) errors.push(`fixture edge source is missing: ${edge.from}`);
    if (!nodeIds.has(edge.to)) errors.push(`fixture edge target is missing: ${edge.to}`);
  }
  for (const state of TEMPLATE_PRESENTATION_STATES) {
    const stateFixture = fixture.states[state];
    if (!stateFixture?.scenario || !stateFixture.expectedBehavior) {
      errors.push(`fixture state is incomplete: ${state}`);
    }
  }
  if (!fixture.search.term || fixture.search.expectedMatch.length === 0) {
    errors.push('fixture search contract is incomplete');
  }
  for (const match of fixture.search.expectedMatch) {
    if (!nodeIds.has(match)) errors.push(`search match is missing from fixture nodes: ${match}`);
  }
  const actualMatches = findTemplateFixtureMatches(fixture, fixture.search.term);
  if (
    actualMatches.length !== fixture.search.expectedMatch.length ||
    actualMatches.some(match => !fixture.search.expectedMatch.includes(match))
  ) {
    errors.push(
      `search term "${fixture.search.term}" matches ${actualMatches.join(', ') || 'no nodes'}; expected ${fixture.search.expectedMatch.join(', ')}`,
    );
  }
  return { valid: errors.length === 0, errors };
}

export const PRESENTATION_BOUNDARY_POLICY = {
  allowedEngineEntryPoints: ['@anokye-labs/kbexplorer-engine/browser'],
  forbiddenRootSourcePrefixes: ['src/engine', 'src/representation/targets'],
  forbiddenTemplateInternalSubpaths: ['/src/', '/test/'],
  forbiddenDomTokens: ['window', 'document', 'HTMLElement', 'import.meta.env'],
} as const;
