import { describe, expect, it } from 'vitest';
import {
  CROSS_TEMPLATE_CONTRACT,
  findTemplateFixtureMatches,
  loadTemplateFixture,
  resolveTemplateFixtureNeighbors,
  resolveTemplateFixtureNode,
  resolveTemplateFixtureProvider,
  validateTemplateContractCompatibility,
  PRESENTATION_BOUNDARY_POLICY,
  TEMPLATE_JOURNEYS,
  TEMPLATE_KEYS,
  TEMPLATE_PRESENTATION_STATES,
  validateTemplateDescriptor,
  validateTemplateFixture,
  type TemplateFixture,
} from '../src';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const fixtureJson = JSON.parse(readFileSync(
  fileURLToPath(new URL('../fixtures/template-fixture.v1.json', import.meta.url)),
  'utf8',
)) as TemplateFixture;

describe('template contracts', () => {
  it('exports the three template keys in canonical order', () => {
    expect(TEMPLATE_KEYS).toEqual(['atlas', 'brief', 'field-guide']);
  });

  it('exports the presentation-only boundary policy contract', () => {
    expect(PRESENTATION_BOUNDARY_POLICY).toEqual({
      allowedEngineEntryPoints: ['@anokye-labs/kbexplorer-engine/browser'],
      additionalEngineEntryPointsByTemplate: {
        atlas: [
          '@anokye-labs/kbexplorer-engine',
          '@anokye-labs/kbexplorer-engine/sources',
          '@anokye-labs/kbexplorer-engine/store',
        ],
        brief: [],
        'field-guide': [],
      },
      forbiddenRootSourcePrefixes: ['src/engine', 'src/representation/targets'],
      forbiddenTemplateInternalSubpaths: ['/src/', '/test/'],
      forbiddenDomTokens: ['window', 'document', 'HTMLElement', 'import.meta.env'],
    });
  });

  it('exports the shared journey, state, and fixture contract', () => {
    expect(TEMPLATE_JOURNEYS).toEqual([
      'open-and-orient',
      'find-by-keyword',
      'deep-dive',
      'move-between-related',
      'recover-cleanly',
    ]);
    expect(TEMPLATE_PRESENTATION_STATES).toEqual([
      'loading',
      'ready',
      'empty',
      'validation-failure',
    ]);
    expect(CROSS_TEMPLATE_CONTRACT.schemaVersion).toBe('kbx.template-contract.v1');
  });

  it('accepts the neutral fixture and rejects a deliberate contract break', () => {
    const fixture = fixtureJson as TemplateFixture;
    expect(validateTemplateFixture(fixture)).toEqual({ valid: true, errors: [] });
    expect(findTemplateFixtureMatches(fixture, fixture.search.term)).toEqual(
      fixture.search.expectedMatch,
    );

    const broken = structuredClone(fixture);
    broken.search.expectedMatch = ['missing:node'];
    broken.edges[0].from = 'missing:node';
    broken.states.empty.expectedBehavior = '';
    expect(validateTemplateFixture(broken).valid).toBe(false);
  });

  it('rejects unsupported node kinds while accepting every supported kind', () => {
    for (const kind of ['repo', 'file', 'issue', 'pr'] as const) {
      const fixture = structuredClone(fixtureJson);
      fixture.nodes[0].kind = kind;
      expect(validateTemplateFixture(fixture)).toEqual({ valid: true, errors: [] });
    }

    const fixture = structuredClone(fixtureJson);
    fixture.nodes[0].kind = 'unsupported' as TemplateFixture['nodes'][number]['kind'];
    expect(validateTemplateFixture(fixture)).toEqual({
      valid: false,
      errors: [`unsupported fixture node kind: unsupported (${fixture.nodes[0].id})`],
    });
  });

  it('rejects a repository node id that is absent from fixture nodes', () => {
    const fixture = structuredClone(fixtureJson);
    fixture.repo.nodeId = 'repo:missing';
    expect(validateTemplateFixture(fixture)).toEqual({
      valid: false,
      errors: ['fixture repository node is missing: repo:missing'],
    });
  });

  it('validates every template descriptor and detects route/key drift', () => {
    for (const [key, route] of [
      ['atlas', '/atlas'],
      ['brief', '/brief'],
      ['field-guide', '/field-guide'],
    ] as const) {
      expect(validateTemplateDescriptor({
        key,
        route,
        title: key,
        summary: `${key} contract`,
      }).valid).toBe(true);
    }
    expect(validateTemplateDescriptor({
      key: 'atlas',
      route: '/wrong',
      title: '',
      summary: '',
    }).valid).toBe(false);
  });

  it('loads provider content, resolves navigation, and checks contract compatibility', () => {
    const fixture = fixtureJson as TemplateFixture;
    const loaded = loadTemplateFixture(fixture);
    expect(loaded.nodesById.size).toBe(fixture.nodes.length);
    expect(resolveTemplateFixtureNode(fixture, 'issue:553')?.title)
      .toBe('Define multi-template web experience');
    expect(resolveTemplateFixtureNeighbors(fixture, 'repo:anokye-labs/kbexplorer-template').map(node => node.id))
      .toEqual([
        'file:README.md',
        'file:content/style-system.md',
        'issue:553',
      ]);
    expect(resolveTemplateFixtureProvider(fixture, 'loading').status).toBe('loading');
    expect(resolveTemplateFixtureProvider(fixture, 'ready').status).toBe('ready');
    expect(resolveTemplateFixtureProvider(fixture, 'error', 'Twin unavailable').message)
      .toBe('Twin unavailable');
    expect(resolveTemplateFixtureProvider(fixture, 'error', 'Validation failed'))
      .toEqual({
        status: 'error',
        nodes: [],
        edges: [],
        message: 'Validation failed',
      });
    expect(resolveTemplateFixtureProvider({ ...fixture, nodes: [] }, 'ready').status).toBe('empty');
    for (const key of TEMPLATE_KEYS) {
      expect(validateTemplateContractCompatibility(
        key,
        CROSS_TEMPLATE_CONTRACT.schemaVersion,
        CROSS_TEMPLATE_CONTRACT.fixtureSchemaVersion,
      ).valid).toBe(true);
    }
    expect(validateTemplateContractCompatibility(
      'atlas',
      'kbx.template-contract.v0',
      'kbx.template-fixture.v0',
    ).valid).toBe(false);
  });
});
