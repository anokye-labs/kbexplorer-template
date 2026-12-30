export type TemplateKey = 'atlas' | 'brief' | 'field-guide';
export type TemplatePresentationState = 'loading' | 'ready' | 'empty' | 'error';
export type TemplateProviderState = 'ready' | 'loading' | 'error';

export interface TemplateDescriptor {
  key: TemplateKey;
  route: `/${string}`;
  title: string;
  summary: string;
}

export interface TemplateFixtureNode {
  id: string;
  title: string;
  cluster: string;
  text: string;
  kind: string;
  state?: 'open' | 'closed';
  number?: number;
  path?: string;
}

export interface TemplateFixtureEdge {
  from: string;
  to: string;
  type: string;
  description: string;
}

export interface TemplateFixtureJourney {
  id: string;
  name: string;
  steps: readonly string[];
}

export interface TemplateFixtureProviderCase {
  id: string;
  state: TemplateProviderState;
  contentId?: string;
  message?: string;
}

export interface TemplateFixtureSearchCase {
  id: string;
  query: string;
  expectedNodeIds: readonly string[];
}

export interface TemplateFixture {
  schemaVersion: 'kbx.template-fixture.v1';
  contractVersion: '1';
  repository: {
    owner: string;
    name: string;
  };
  nodes: readonly TemplateFixtureNode[];
  edges: readonly TemplateFixtureEdge[];
  journeys: readonly TemplateFixtureJourney[];
  presentationStates: readonly TemplatePresentationState[];
  providerCases: readonly TemplateFixtureProviderCase[];
  searchCases: readonly TemplateFixtureSearchCase[];
}

export interface TemplateFixtureLoad {
  nodesById: ReadonlyMap<string, TemplateFixtureNode>;
  incidentEdgesById: ReadonlyMap<string, TemplateFixtureEdge[]>;
}

export interface TemplateProviderResult {
  status: TemplatePresentationState;
  nodes: readonly TemplateFixtureNode[];
  edges: readonly TemplateFixtureEdge[];
  message?: string;
}

export const TEMPLATE_KEYS: readonly TemplateKey[] = ['atlas', 'brief', 'field-guide'];

export const TEMPLATE_JOURNEYS = [
  'open-and-orient',
  'find-by-keyword',
  'deep-dive',
  'move-between-related',
  'recover-cleanly',
] as const;

export const CROSS_TEMPLATE_CONTRACT = {
  schemaVersion: 'kbx.template-contract.v1',
  fixtureSchemaVersion: 'kbx.template-fixture.v1',
  consumerFixtureVersion: '1',
  journeys: TEMPLATE_JOURNEYS,
  presentationStates: ['loading', 'ready', 'empty', 'error'] as const,
  publishedSeams: [
    'registry-data',
    'provider-output',
    'manifest-object',
    'view-kit-primitives',
  ] as const,
} as const;

export const PRESENTATION_BOUNDARY_POLICY = {
  allowedEngineEntryPoints: ['@anokye-labs/kbexplorer-engine/browser'],
  forbiddenRootSourcePrefixes: ['src/engine', 'src/representation/targets'],
  forbiddenTemplateInternalSubpaths: ['/src/', '/test/'],
  forbiddenDomTokens: ['window', 'document', 'HTMLElement', 'import.meta.env'],
} as const;

export function validateTemplateDescriptor(descriptor: TemplateDescriptor): readonly string[] {
  const errors: string[] = [];
  if (!TEMPLATE_KEYS.includes(descriptor.key)) errors.push(`unknown template key: ${descriptor.key}`);
  if (!descriptor.route.startsWith('/')) errors.push(`route must start with /: ${descriptor.route}`);
  if (!descriptor.title.trim()) errors.push(`title is required for ${descriptor.key}`);
  if (!descriptor.summary.trim()) errors.push(`summary is required for ${descriptor.key}`);
  if (descriptor.route !== `/${descriptor.key}`) {
    errors.push(`route ${descriptor.route} must match template key ${descriptor.key}`);
  }
  return errors;
}

export function validateTemplateFixture(fixture: TemplateFixture): readonly string[] {
  const errors: string[] = [];
  if (fixture.schemaVersion !== CROSS_TEMPLATE_CONTRACT.fixtureSchemaVersion) {
    errors.push(`unsupported fixture schema: ${String(fixture.schemaVersion)}`);
  }
  if (fixture.contractVersion !== CROSS_TEMPLATE_CONTRACT.consumerFixtureVersion) {
    errors.push(`unsupported contract version: ${String(fixture.contractVersion)}`);
  }
  if (!fixture.repository.owner.trim() || !fixture.repository.name.trim()) {
    errors.push('repository identity is required');
  }
  const nodeIds = new Set(fixture.nodes.map(node => node.id));
  if (nodeIds.size !== fixture.nodes.length) errors.push('fixture node ids must be unique');
  if (fixture.nodes.length === 0) errors.push('fixture must contain nodes');
  for (const edge of fixture.edges) {
    if (!nodeIds.has(edge.from)) errors.push(`edge starts at missing node: ${edge.from}`);
    if (!nodeIds.has(edge.to)) errors.push(`edge ends at missing node: ${edge.to}`);
  }
  for (const journey of fixture.journeys) {
    if (!journey.id.trim()) errors.push('journey id is required');
    if (journey.steps.length === 0) errors.push(`journey ${journey.id} must contain steps`);
  }
  for (const state of CROSS_TEMPLATE_CONTRACT.presentationStates) {
    if (!fixture.presentationStates.includes(state)) {
      errors.push(`fixture is missing presentation state: ${state}`);
    }
  }
  for (const searchCase of fixture.searchCases) {
    if (!searchCase.query.trim()) errors.push(`search case ${searchCase.id} requires a query`);
    for (const expectedId of searchCase.expectedNodeIds) {
      if (!nodeIds.has(expectedId)) {
        errors.push(`search case ${searchCase.id} references missing node: ${expectedId}`);
      }
    }
  }
  for (const providerCase of fixture.providerCases) {
    if (providerCase.contentId && !nodeIds.has(providerCase.contentId)) {
      errors.push(`provider case ${providerCase.id} references missing node: ${providerCase.contentId}`);
    }
  }
  return errors;
}

export function searchTemplateFixture(
  fixture: TemplateFixture,
  query: string,
): readonly TemplateFixtureNode[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return fixture.nodes;
  return fixture.nodes.filter(node =>
    `${node.id} ${node.number ? `#${node.number}` : ''} ${node.title} ${node.kind} ${node.text} ${node.path ?? ''}`
      .toLocaleLowerCase()
      .includes(normalized),
  );
}

export function loadTemplateFixture(fixture: TemplateFixture): TemplateFixtureLoad {
  const errors = validateTemplateFixture(fixture);
  if (errors.length > 0) throw new Error(`Invalid template fixture: ${errors.join('; ')}`);
  const nodesById = new Map(fixture.nodes.map(node => [node.id, node]));
  const incidentEdgesById = new Map<string, TemplateFixtureEdge[]>();
  for (const node of fixture.nodes) incidentEdgesById.set(node.id, []);
  for (const edge of fixture.edges) {
    incidentEdgesById.set(edge.from, [...(incidentEdgesById.get(edge.from) ?? []), edge]);
    incidentEdgesById.set(edge.to, [...(incidentEdgesById.get(edge.to) ?? []), edge]);
  }
  return { nodesById, incidentEdgesById };
}

export function resolveTemplateFixtureNode(
  fixture: TemplateFixture,
  nodeId: string,
): TemplateFixtureNode | null {
  return loadTemplateFixture(fixture).nodesById.get(nodeId) ?? null;
}

export function resolveTemplateFixtureNeighbors(
  fixture: TemplateFixture,
  nodeId: string,
): readonly TemplateFixtureNode[] {
  const loaded = loadTemplateFixture(fixture);
  if (!loaded.nodesById.has(nodeId)) return [];
  const neighborIds = new Set<string>();
  for (const edge of loaded.incidentEdgesById.get(nodeId) ?? []) {
    if (edge.from !== nodeId) neighborIds.add(edge.from);
    if (edge.to !== nodeId) neighborIds.add(edge.to);
  }
  return [...neighborIds]
    .map(id => loaded.nodesById.get(id))
    .filter((node): node is TemplateFixtureNode => node !== undefined);
}

export function resolveTemplateProvider(
  fixture: TemplateFixture,
  providerCase: TemplateFixtureProviderCase,
): TemplateProviderResult {
  if (providerCase.state === 'loading') {
    return { status: 'loading', nodes: [], edges: [], message: providerCase.message };
  }
  if (providerCase.state === 'error') {
    return {
      status: 'error',
      nodes: [],
      edges: [],
      message: providerCase.message ?? 'Provider content unavailable',
    };
  }
  if (fixture.nodes.length === 0) {
    return { status: 'empty', nodes: [], edges: [], message: providerCase.message };
  }
  return { status: 'ready', nodes: fixture.nodes, edges: fixture.edges, message: providerCase.message };
}

export function isTemplateContractCompatible(
  fixture: TemplateFixture,
  consumerVersion = CROSS_TEMPLATE_CONTRACT.consumerFixtureVersion,
): boolean {
  return fixture.schemaVersion === CROSS_TEMPLATE_CONTRACT.fixtureSchemaVersion
    && fixture.contractVersion === consumerVersion;
}
