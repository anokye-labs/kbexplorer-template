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
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { App } from '../src/App';

const neutralFixture = JSON.parse(readFileSync(
  fileURLToPath(new URL('../../template-contracts/fixtures/template-fixture.v1.json', import.meta.url)),
  'utf8',
)) as TemplateFixture;

describe('template descriptor', () => {
  it('declares the full descriptor contract', () => {
    expect(templateDescriptor.key).toBe('field-guide');
    expect(templateDescriptor.route.startsWith('/')).toBe(true);
    expect(templateDescriptor.title.length).toBeGreaterThan(0);
    expect(templateDescriptor.summary.length).toBeGreaterThan(0);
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
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain(templateDescriptor.title);
    expect(html).toContain(templateDescriptor.summary);
  });
});
