import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  PRESENTATION_BOUNDARY_POLICY,
  TEMPLATE_KEYS,
  isTemplateContractCompatible,
  loadTemplateFixture,
  resolveTemplateFixtureNeighbors,
  resolveTemplateFixtureNode,
  resolveTemplateProvider,
  searchTemplateFixture,
  validateTemplateDescriptor,
  validateTemplateFixture,
  type TemplateFixture,
} from '../src';
import { templateDescriptor as atlas } from '../../template-atlas/src/template';
import { templateDescriptor as brief } from '../../template-brief/src/template';
import { templateDescriptor as fieldGuide } from '../../template-field-guide/src/template';

const fixturePath = fileURLToPath(new URL('../fixtures/template-fixture.v1.json', import.meta.url));
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as TemplateFixture;

describe('template contracts', () => {
  it('exports the three template keys in canonical order', () => {
    expect(TEMPLATE_KEYS).toEqual(['atlas', 'brief', 'field-guide']);
  });

  it('exports the presentation-only boundary policy contract', () => {
    expect(PRESENTATION_BOUNDARY_POLICY).toEqual({
      allowedEngineEntryPoints: ['@anokye-labs/kbexplorer-engine/browser'],
      forbiddenRootSourcePrefixes: ['src/engine', 'src/representation/targets'],
      forbiddenTemplateInternalSubpaths: ['/src/', '/test/'],
      forbiddenDomTokens: ['window', 'document', 'HTMLElement', 'import.meta.env'],
    });
  });

  it('accepts the neutral fixture and all three template descriptors', () => {
    expect(validateTemplateFixture(fixture)).toEqual([]);
    for (const descriptor of [atlas, brief, fieldGuide]) {
      expect(validateTemplateDescriptor(descriptor)).toEqual([]);
    }
  });

  it('runs shared search and provider-state contract cases', () => {
    for (const searchCase of fixture.searchCases) {
      expect(searchTemplateFixture(fixture, searchCase.query).map(node => node.id))
        .toEqual(searchCase.expectedNodeIds);
    }
    expect(fixture.providerCases.map(providerCase => providerCase.state))
      .toEqual(['ready', 'loading', 'error']);
    expect(fixture.presentationStates).toEqual(['loading', 'ready', 'empty', 'error']);
    expect(isTemplateContractCompatible(fixture)).toBe(true);
    expect(isTemplateContractCompatible(fixture, '2')).toBe(false);
  });

  it('loads provider content and resolves node navigation', () => {
    const loaded = loadTemplateFixture(fixture);
    expect(loaded.nodesById.size).toBe(fixture.nodes.length);
    expect(resolveTemplateFixtureNode(fixture, 'issue:559')?.title)
      .toBe('Add the cross-template contract and fixture validation matrix');
    expect(resolveTemplateFixtureNeighbors(fixture, 'repo:anokye-labs/kbexplorer-template')
      .map(node => node.id)).toContain('file:content/style-system.md');
    expect(resolveTemplateProvider(fixture, fixture.providerCases[0]).status).toBe('ready');
    expect(resolveTemplateProvider(fixture, fixture.providerCases[1]).status).toBe('loading');
    expect(resolveTemplateProvider(fixture, fixture.providerCases[2]).status).toBe('error');
  });

  it('detects a deliberate fixture contract break', () => {
    const broken = {
      ...fixture,
      contractVersion: 'future',
      edges: [
        ...fixture.edges,
        { from: 'missing-node', to: 'issue:559', type: 'blocks', description: 'Broken edge' },
      ],
    } as TemplateFixture;

    expect(validateTemplateFixture(broken)).toContain('unsupported contract version: future');
    expect(validateTemplateFixture(broken)).toContain('edge starts at missing node: missing-node');
  });
});
