import { describe, expect, it } from 'vitest';
import { templateDescriptor } from '../src/template';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  findTemplateFixtureMatches,
  loadTemplateFixture,
  resolveTemplateFixtureNeighbors,
  resolveTemplateFixtureProvider,
  validateTemplateFixture,
  type TemplateFixture,
} from '../../template-contracts/src';

const neutralFixture = JSON.parse(readFileSync(
  fileURLToPath(new URL('../../template-contracts/fixtures/template-fixture.v1.json', import.meta.url)),
  'utf8',
)) as TemplateFixture;

describe('Repository Atlas template descriptor', () => {
  it('uses the approved baseline key and route', () => {
    expect(templateDescriptor.key).toBe('atlas');
    expect(templateDescriptor.route).toBe('/atlas');
  });

  it('describes the existing repository explorer', () => {
    expect(templateDescriptor.title).toBe('Repository Atlas');
    expect(templateDescriptor.summary).toContain('baseline KBX repository explorer');
  });

  it('conforms to and searches the shared neutral fixture', () => {
    expect(validateTemplateFixture(neutralFixture).valid).toBe(true);
    expect(loadTemplateFixture(neutralFixture).nodesById.size).toBe(neutralFixture.nodes.length);
    expect(resolveTemplateFixtureNeighbors(
      neutralFixture,
      'repo:anokye-labs/kbexplorer-template',
    ).map(node => node.id)).toContain('issue:553');
    expect(resolveTemplateFixtureProvider(neutralFixture, 'ready').status).toBe('ready');
    expect(findTemplateFixtureMatches(neutralFixture, neutralFixture.search.term))
      .toEqual(neutralFixture.search.expectedMatch);
  });
});
