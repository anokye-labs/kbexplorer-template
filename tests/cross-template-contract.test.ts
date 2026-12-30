import { describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CROSS_TEMPLATE_CONTRACT,
  loadTemplateFixture,
  PRESENTATION_BOUNDARY_POLICY,
  resolveTemplateFixtureNeighbors,
  resolveTemplateFixtureProvider,
  TEMPLATE_JOURNEYS,
  TEMPLATE_KEYS,
  validateTemplateDescriptor,
  validateTemplateFixture,
  type TemplateDescriptor,
  type TemplateFixture,
  type TemplateKey,
} from '../packages/template-contracts/src';
import {
  ADDITIONAL_ENGINE_ENTRY_POINTS_BY_TEMPLATE,
  ALLOWED_ENGINE_ENTRY_POINTS,
  findForbiddenEngineImports,
  validateFixtureEdges,
  extractTemplateDescriptor,
  findIdentifierNames,
  findForbiddenPresentationSpecifiers,
  validateFixtureSearch,
  validateFixtureNodes,
  findForbiddenDomTokens,
} from '../scripts/validate-cross-template-contract.mjs';
import {
  buildBriefItems,
  filterBriefItems,
} from '../packages/template-brief/src/briefing-model';
import { buildSearchIndex, searchIndex } from '../packages/template-atlas/src/search';
import type { KBGraph, KBNode } from '@anokye-labs/kbexplorer-core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { App as FieldGuideApp } from '../packages/template-field-guide/src/App';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_PATH = join(REPO_ROOT, 'packages', 'template-contracts', 'fixtures', 'template-fixture.v1.json');
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as TemplateFixture;

const targetWorkspace = process.env.TEMPLATE_MATRIX_TARGET;
const targets: TemplateKey[] = targetWorkspace
  ? [targetWorkspace.endsWith('atlas') ? 'atlas' : targetWorkspace.endsWith('brief') ? 'brief' : 'field-guide']
  : [...TEMPLATE_KEYS];

const descriptorSources: Record<TemplateKey, string> = {
  atlas: join(REPO_ROOT, 'packages', 'template-atlas', 'src', 'template.ts'),
  brief: join(REPO_ROOT, 'packages', 'template-brief', 'src', 'template.ts'),
  'field-guide': join(REPO_ROOT, 'packages', 'template-field-guide', 'src', 'template.ts'),
};

function extractDescriptor(source: string): TemplateDescriptor {
  const descriptor = extractTemplateDescriptor(source);
  return {
    key: (descriptor.key ?? '') as TemplateKey,
    route: (descriptor.route ?? '') as `/${string}`,
    title: descriptor.title ?? '',
    summary: descriptor.summary ?? '',
  };
}

function sourceFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name) ? [path] : [];
  });
}

function fixtureToBriefGraph(fixture: TemplateFixture): KBGraph {
  const nodes: KBNode[] = fixture.nodes.map(node => {
    const source = node.kind === 'repo'
      ? { type: 'repository', owner: fixture.repo.owner, repo: fixture.repo.name } as KBNode['source']
      : node.kind === 'file'
        ? { type: 'file', path: node.path ?? node.id } as KBNode['source']
        : node.kind === 'issue'
          ? { type: 'issue', number: node.number ?? 0, state: node.state ?? 'open' } as KBNode['source']
          : { type: 'pull_request', number: node.number ?? 0, state: node.state ?? 'open' } as KBNode['source'];
    return {
      id: node.id,
      title: node.title,
      cluster: node.kind,
      content: node.searchText ?? '',
      rawContent: node.searchText ?? node.title,
      connections: [],
      source,
    };
  });
  const related: Record<string, string[]> = {};
  for (const node of nodes) related[node.id] = [];
  const edges = fixture.edges.map(edge => ({
    from: edge.from,
    to: edge.to,
    type: edge.type,
    description: edge.type,
    source: 'inferred',
    weight: 1,
  })) as KBGraph['edges'];
  for (const edge of edges) {
    related[edge.from] = [...new Set([...(related[edge.from] ?? []), edge.to])];
    related[edge.to] = [...new Set([...(related[edge.to] ?? []), edge.from])];
  }
  return {
    nodes,
    edges,
    clusters: [...new Set(nodes.map(node => node.cluster))].map(id => ({
      id,
      name: id,
      color: '#35634f',
    })),
    related,
  };
}

describe('cross-template contract matrix', () => {
  it('uses the published contract and neutral fixture for every template', () => {
    expect(validateTemplateFixture(fixture).valid).toBe(true);
    expect(CROSS_TEMPLATE_CONTRACT.fixtureSchemaVersion).toBe(fixture.schemaVersion);
    expect(TEMPLATE_JOURNEYS).toHaveLength(5);

    for (const key of targets) {
      const descriptor = extractDescriptor(readFileSync(descriptorSources[key], 'utf8'));
      expect(descriptor.key).toBe(key);
      expect(validateTemplateDescriptor(descriptor), key).toEqual({ valid: true, errors: [] });
    }
  });

  it('allows only declared Engine package exports for each template', () => {
    const enginePackage = JSON.parse(
      readFileSync(
        resolve(REPO_ROOT, 'node_modules', '@anokye-labs', 'kbexplorer-engine', 'package.json'),
        'utf8',
      ),
    ) as { exports: Record<string, unknown> };
    const engineRoot = '@anokye-labs/kbexplorer-engine';
    const publishedEntryPoints = new Set(
      Object.keys(enginePackage.exports).map(path =>
        path === '.' ? engineRoot : `${engineRoot}${path.slice(1)}`,
      ),
    );

    expect(ALLOWED_ENGINE_ENTRY_POINTS).toEqual(PRESENTATION_BOUNDARY_POLICY.allowedEngineEntryPoints);
    expect(ADDITIONAL_ENGINE_ENTRY_POINTS_BY_TEMPLATE)
      .toEqual(PRESENTATION_BOUNDARY_POLICY.additionalEngineEntryPointsByTemplate);
    for (const entryPoint of [
      ...ALLOWED_ENGINE_ENTRY_POINTS,
      ...Object.values(ADDITIONAL_ENGINE_ENTRY_POINTS_BY_TEMPLATE).flat(),
    ]) {
      expect(publishedEntryPoints, `${entryPoint} is a published Engine export`).toContain(entryPoint);
    }
  });

  for (const key of targets) {
    it(`${key} loads provider content and resolves fixture navigation`, () => {
      const loaded = loadTemplateFixture(fixture);
      expect(loaded.nodesById.get('issue:553')?.title)
        .toBe('Define multi-template web experience');
      expect(resolveTemplateFixtureNeighbors(
        fixture,
        'repo:anokye-labs/kbexplorer-template',
      ).map(node => node.id)).toContain('issue:553');
      expect(resolveTemplateFixtureProvider(fixture, 'loading').status).toBe('loading');
      expect(resolveTemplateFixtureProvider(fixture, 'ready').nodes).toEqual(fixture.nodes);
      expect(resolveTemplateFixtureProvider(fixture, 'error', 'Provider unavailable').status)
        .toBe('error');
      expect(resolveTemplateFixtureProvider(
        { ...fixture, nodes: [] },
        'ready',
      ).status).toBe('empty');
    });

    it(`${key} consumes only the public presentation boundary`, () => {
      const templateRoot = join(REPO_ROOT, 'packages', `template-${key}`);
      for (const file of sourceFiles(join(templateRoot, 'src'))) {
        const source = readFileSync(file, 'utf8');
        expect(findForbiddenEngineImports(source, key), `${file} imports non-public Engine entry points`).toEqual([]);
        expect(
          findForbiddenPresentationSpecifiers(source, file, templateRoot),
          `${file} imports forbidden presentation sources`,
        ).toEqual([]);
      }
    });

    it(`${key} does not duplicate another template's domain projection`, () => {
      const templateRoot = join(REPO_ROOT, 'packages', `template-${key}`);
      for (const file of sourceFiles(join(templateRoot, 'src'))) {
        const source = readFileSync(file, 'utf8');
        if (key !== 'brief') {
          expect(
            findIdentifierNames(
              source,
              ['buildBriefItems', 'filterBriefItems', 'getBriefStats', 'resolvePresentationState'],
            ),
            `${file} copied the Brief domain projection`,
          ).toEqual([]);
        }
      }
    });
  }

  it('exercises positive real behavior for Atlas and Brief', () => {
    const nodes: KBNode[] = fixture.nodes.map(node => {
      const source = node.kind === 'repo'
        ? { type: 'repository', owner: fixture.repo.owner, repo: fixture.repo.name } as KBNode['source']
        : node.kind === 'file'
          ? { type: 'file', path: node.path ?? node.id } as KBNode['source']
          : node.kind === 'issue'
            ? { type: 'issue', number: node.number ?? 0, state: node.state ?? 'open', labels: [] } as KBNode['source']
            : { type: 'pull_request', number: node.number ?? 0, state: node.state ?? 'open' } as KBNode['source'];
      return {
        id: node.id,
        title: node.title,
        cluster: node.kind,
        content: node.searchText ?? '',
        rawContent: node.searchText ?? node.title,
        connections: [],
        source,
      };
    });
    const atlasIndex = buildSearchIndex(nodes);
    expect(new Set(searchIndex(atlasIndex, fixture.search.term).map(result => result.nodeId)))
      .toEqual(new Set(fixture.search.expectedMatch));

    const graph = fixtureToBriefGraph(fixture);
    const briefMatches = filterBriefItems(
      buildBriefItems(graph),
      'all',
      fixture.search.term,
    ).map(item => item.id);
    expect(new Set(briefMatches)).toEqual(new Set(fixture.search.expectedMatch));
  });

  it('renders the real Field Guide entry and exposes its public journey', () => {
    const html = renderToStaticMarkup(createElement(FieldGuideApp));
    expect(html).toContain('Guided Field Guide');
    expect(html).toContain('Scaffolded field-guide presentation template');
  });

  it('repeatably fails Brief real search if search stops returning known fixture matches', () => {
    const graph = fixtureToBriefGraph(fixture);
    const positive = filterBriefItems(
      buildBriefItems(graph),
      'all',
      fixture.search.term,
    ).map(item => item.id);
    expect(new Set(positive)).toEqual(new Set(fixture.search.expectedMatch));

    const brokenGraph = structuredClone(graph);
    for (const node of brokenGraph.nodes) {
      node.title = 'No matching content';
      node.rawContent = '';
      node.content = '';
    }
    const broken = filterBriefItems(
      buildBriefItems(brokenGraph),
      'all',
      fixture.search.term,
    ).map(item => item.id);
    expect(new Set(broken)).not.toEqual(new Set(fixture.search.expectedMatch));
  });

  it('asserts exact positive matches through Atlas and Brief real search implementations', () => {
    const nodes: KBNode[] = fixture.nodes.map(node => {
      const source = node.kind === 'repo'
        ? { type: 'repository', owner: fixture.repo.owner, repo: fixture.repo.name } as KBNode['source']
        : node.kind === 'file'
          ? { type: 'file', path: node.path ?? node.id } as KBNode['source']
          : node.kind === 'issue'
            ? { type: 'issue', number: node.number ?? 0, state: node.state ?? 'open', labels: [] } as KBNode['source']
            : { type: 'pull_request', number: node.number ?? 0, state: node.state ?? 'open' } as KBNode['source'];
      return {
        id: node.id,
        title: node.title,
        cluster: node.kind,
        content: node.searchText ?? '',
        rawContent: node.searchText ?? node.title,
        connections: [],
        source,
      };
    });
    const atlasMatches = searchIndex(buildSearchIndex(nodes), fixture.search.term).map(result => result.nodeId);
    expect(new Set(atlasMatches)).toEqual(new Set(fixture.search.expectedMatch));

    const graph = fixtureToBriefGraph(fixture);
    const briefMatches = filterBriefItems(
      buildBriefItems(graph),
      'all',
      fixture.search.term,
    ).map(item => item.id);
    expect(new Set(briefMatches)).toEqual(new Set(fixture.search.expectedMatch));
  });

  it('detects a deliberate cross-template contract break', () => {
    const brokenDescriptor = extractDescriptor(
      readFileSync(descriptorSources.atlas, 'utf8'),
    );
    expect(validateTemplateDescriptor({ ...brokenDescriptor, route: '/wrong' }).valid).toBe(false);
    const atlasSource = readFileSync(descriptorSources.atlas, 'utf8');
    for (const replacement of ["key: 'brief'", '']) {
      const changed = atlasSource.replace("key: 'atlas'", replacement);
      expect(extractDescriptor(changed).key).not.toBe('atlas');
    }

    const brokenFixture = structuredClone(fixture);
    brokenFixture.nodes = [];
    expect(validateTemplateFixture(brokenFixture).valid).toBe(false);
  });

  it('rejects missing edge endpoints in standalone validation', () => {
    for (const endpoint of ['from', 'to'] as const) {
      const brokenFixture = structuredClone(fixture);
      brokenFixture.edges[0][endpoint] = 'missing:node';
      expect(() => validateFixtureEdges(brokenFixture)).toThrow('missing:node');
    }
  });

  it('rejects fixture search expectations that the node data cannot satisfy', () => {
    const brokenFixture = structuredClone(fixture);
    brokenFixture.search.term = 'not present';
    expect(() => validateFixtureSearch(brokenFixture)).toThrow('not present');
    brokenFixture.search.term = 'responsive layout';
    brokenFixture.search.expectedMatch = ['missing:node'];
    expect(() => validateFixtureSearch(brokenFixture))
      .toThrow('Fixture search expected match is missing from fixture nodes: missing:node');
  });

  it('rejects non-public Engine imports in standalone validation', () => {
    expect(ALLOWED_ENGINE_ENTRY_POINTS).toEqual(PRESENTATION_BOUNDARY_POLICY.allowedEngineEntryPoints);
    for (const source of [
      "import x from '@anokye-labs/kbexplorer-engine/internal'",
      "export * from '@anokye-labs/kbexplorer-engine/internal'",
      "import('@anokye-labs/kbexplorer-engine/internal')",
      "require('@anokye-labs/kbexplorer-engine/internal')",
      "import x = require('@anokye-labs/kbexplorer-engine/internal')",
      "import x from '@anokye-labs/kbexplorer-engine'",
      "type Hidden = import('@anokye-labs/kbexplorer-engine/internal').Hidden",
    ]) {
      expect(findForbiddenEngineImports(source)).toHaveLength(1);
    }
    expect(findForbiddenEngineImports("import x from '@anokye-labs/kbexplorer-engine/sources'", 'atlas')).toEqual([]);
    expect(findForbiddenEngineImports("import x from '@anokye-labs/kbexplorer-engine/sources'", 'brief')).toHaveLength(1);
    expect(findForbiddenEngineImports("import x from '@anokye-labs/kbexplorer-engine/internal'", 'atlas')).toHaveLength(1);
    expect(findForbiddenEngineImports("import x from '@anokye-labs/kbexplorer-engine/browser'")).toEqual([]);
    expect(findForbiddenEngineImports("// import '@anokye-labs/kbexplorer-engine/internal'")).toEqual([]);
  });

  it('rejects forbidden sibling template type queries', () => {
    const root = join(REPO_ROOT, 'packages', 'template-atlas');
    const file = join(root, 'src', 'App.tsx');
    expect(findForbiddenPresentationSpecifiers(
      "type Hidden = import('@anokye-labs/kbexplorer-template-brief').Hidden",
      file,
      root,
    )).toEqual(['@anokye-labs/kbexplorer-template-brief']);
  });

  it('rejects DOM assumptions in presentation sources', () => {
    expect(findForbiddenDomTokens(`
      export function readGlobal() { return window.location.href; }
    `)).toEqual(['window']);
    expect(findForbiddenDomTokens(`
      const value = import.meta.env.VITE_KB_LOCAL;
      const element = document.querySelector('main');
      const node = new HTMLElement();
    `)).toEqual(['import.meta.env', 'document', 'HTMLElement']);
    expect(findForbiddenDomTokens(`
      interface WindowOptions { window: string; }
      function render(windowName: string) { return windowName; }
    `)).toEqual([]);

    expect(findForbiddenDomTokens(`
      const root = document.querySelector('main');
    `)).toEqual(['document']);
    expect(findForbiddenDomTokens(`
      function render(root = window.location.href) { return root; }
    `)).toEqual(['window']);
    expect(findForbiddenDomTokens(`
      const config = { root: document };
    `)).toEqual(['document']);
    expect(findForbiddenDomTokens(`
      const { document: value } = source;
      const { root = window } = source;
    `)).toEqual(['window']);
    expect(findForbiddenDomTokens(`
      const { document: value } = source;
    `)).toEqual([]);
    expect(findForbiddenDomTokens(`
      const { [document]: value } = source;
    `)).toEqual(['document']);
    expect(findForbiddenDomTokens(`
      const env = import.meta['env'];
    `)).toEqual(['import.meta.env']);

    const contractsRoot = join(REPO_ROOT, 'packages', 'template-contracts', 'src');
    for (const file of sourceFiles(contractsRoot)) {
      const violations = findForbiddenDomTokens(readFileSync(file, 'utf8'));
      expect(violations, `${file} uses forbidden DOM assumptions`).toEqual([]);
    }
  });

  it('validates DOM assumptions in shared contract files without banning browser APIs in templates', () => {
    const root = mkdtempSync(join(tmpdir(), 'cross-template-contract-'));
    try {
      const scripts = join(root, 'scripts');
      const contracts = join(root, 'packages', 'template-contracts');
      const template = join(root, 'packages', 'template-atlas', 'src');
      mkdirSync(scripts, { recursive: true });
      mkdirSync(join(contracts, 'src'), { recursive: true });
      mkdirSync(join(contracts, 'fixtures'), { recursive: true });
      mkdirSync(template, { recursive: true });
      copyFileSync(join(REPO_ROOT, 'scripts', 'validate-cross-template-contract.mjs'), join(scripts, 'validate-cross-template-contract.mjs'));
      copyFileSync(FIXTURE_PATH, join(contracts, 'fixtures', 'template-fixture.v1.json'));
      symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'junction');
      writeFileSync(join(template, 'template.ts'), `
        export const templateDescriptor = { key: 'atlas', route: '/atlas' };
        document.querySelector('main');
      `);
      const contractFile = join(contracts, 'src', 'contract.ts');
      const run = () => spawnSync(process.execPath, [
        join(scripts, 'validate-cross-template-contract.mjs'), '--template', 'atlas',
      ], { encoding: 'utf8' });

      writeFileSync(contractFile, 'export const value = 1;');
      expect(run().status).toBe(0);
      writeFileSync(contractFile, 'export const value = document;');
      const result = run();
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(contractFile);
      expect(result.stderr).toContain('document');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reads each consumer package manifest for contract compatibility', () => {
    for (const key of targets) {
      const packageJson = JSON.parse(readFileSync(
        join(REPO_ROOT, 'packages', `template-${key}`, 'package.json'),
        'utf8',
      )) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      expect(
        packageJson.dependencies?.['@anokye-labs/kbexplorer-template-contracts'],
        `template-${key} declares the shared contract`,
      ).toBeDefined();
    }
  });

  it('catches a deliberate break in the real Brief search behavior', () => {
    const expectedMatches = fixture.search.expectedMatch;
    const originalItems = buildBriefItems(fixtureToBriefGraph(fixture));
    expect(filterBriefItems(originalItems, 'all', fixture.search.term).map(item => item.id).sort())
      .toEqual([...expectedMatches].sort());

    const brokenFixture = structuredClone(fixture);
    const styleNode = brokenFixture.nodes.find(node => node.id === 'file:content/style-system.md');
    expect(styleNode).toBeDefined();
    if (!styleNode) return;
    styleNode.searchText = 'unrelated content';

    const graph = fixtureToBriefGraph(brokenFixture);
    const items = buildBriefItems(graph);
    expect(filterBriefItems(items, 'all', brokenFixture.search.term).map(item => item.id).sort())
      .toEqual(expectedMatches.filter(id => id !== styleNode.id).sort());
  });

  it('reads each consumer manifest and verifies the published contract dependency', () => {
    for (const key of targets) {
      const packageJson = JSON.parse(readFileSync(
        join(REPO_ROOT, 'packages', `template-${key}`, 'package.json'),
        'utf8',
      )) as { dependencies?: Record<string, string> };
      expect(
        packageJson.dependencies?.['@anokye-labs/kbexplorer-template-contracts'],
        `template-${key} consumes template-contracts`,
      ).toBeDefined();
    }
  });

  it('detects DOM references in declaration initializers and defaults but not declaration names', () => {
    for (const [source, token] of [
      ['const root = document;', 'document'],
      ['function f(root = window) {}', 'window'],
      ['const value = { root: document };', 'document'],
      ['class Example { root = window; }', 'window'],
      ['const { root = document } = value;', 'document'],
      ['enum Example { Root = window }', 'window'],
    ]) {
      expect(findForbiddenDomTokens(source), source).toEqual([token]);
    }
    for (const source of [
      'const document = 1;',
      'function f(window: string) {}',
      'interface Options { window: string; }',
      'const value = { document: 1 };',
      'class Example { window = 1; }',
      'const { value: document } = source;',
    ]) {
      expect(findForbiddenDomTokens(source), source).toEqual([]);
    }
  });

  it('rejects incomplete repository identity, duplicate nodes, missing repository nodes, and invalid kinds', () => {
    const cases: Array<[(broken: TemplateFixture) => void, string]> = [
      [broken => { broken.repo.owner = ''; }, 'repository identity is incomplete'],
      [broken => { broken.nodes.push(structuredClone(broken.nodes[1])); }, 'node ids must be unique'],
      [broken => { broken.repo.nodeId = 'repo:missing'; }, 'repository node is missing: repo:missing'],
      [broken => { broken.nodes[0].kind = 'unsupported' as TemplateFixture['nodes'][number]['kind']; }, 'Unsupported fixture node kind: unsupported'],
    ];
    for (const [mutate, error] of cases) {
      const broken = structuredClone(fixture);
      mutate(broken);
      expect(() => validateFixtureNodes(broken)).toThrow(error);
    }
  });

  it('reads descriptor key and route from the AST and ignores comment text', () => {
    expect(extractTemplateDescriptor(`
      export const templateDescriptor = {
        key: 'atlas',
        route: '/atlas',
        title: 'Atlas',
        summary: 'Map',
      };
    `)).toEqual({ key: 'atlas', route: '/atlas', title: 'Atlas', summary: 'Map' });
    expect(extractTemplateDescriptor(`
      // key: 'brief'
      export const templateDescriptor = {
        route: '/atlas',
        title: 'Atlas',
        summary: 'Map',
      };
    `)).toEqual({ key: null, route: '/atlas', title: 'Atlas', summary: 'Map' });
    const descriptor = extractDescriptor(`
      // title: 'Old title'
      // summary: 'Old summary'
      export const templateDescriptor = { key: 'atlas', route: '/atlas', title: '', summary: '' };
    `);
    expect(validateTemplateDescriptor(descriptor).errors).toEqual(['title must not be empty', 'summary must not be empty']);
  });

  it('uses AST identifiers instead of substring matching for duplicate projections', () => {
    const names = ['buildBriefItems', 'filterBriefItems', 'getBriefStats', 'resolvePresentationState'];
    expect(findIdentifierNames("export function buildBriefItems() {}", names)).toEqual(['buildBriefItems']);
    expect(findIdentifierNames("// buildBriefItems\nconst safe = 1;", names)).toEqual([]);
  });

  it('does not flag comment or string text as forbidden presentation imports', () => {
    expect(findForbiddenPresentationSpecifiers(`
      // import '../../../src/engine/index'
      const explanation = "src/representation/targets";
      import '@anokye-labs/kbexplorer-template-contracts';
    `)).toEqual([]);
    expect(findForbiddenPresentationSpecifiers(`
      import '../../../src/engine/index';
      import '@anokye-labs/kbexplorer-template-brief/src/template';
    `)).toHaveLength(2);
  });

  it('rejects relative sibling-template imports by resolved path', () => {
    const atlasRoot = join(REPO_ROOT, 'packages', 'template-atlas');
    const atlasApp = join(atlasRoot, 'src', 'App.tsx');
    expect(findForbiddenPresentationSpecifiers(
      "import { templateDescriptor } from '../../template-brief/src/template';",
      atlasApp,
      atlasRoot,
    )).toEqual(['../../template-brief/src/template']);
  });

  it('rejects bare sibling-template package imports', () => {
    const atlasRoot = join(REPO_ROOT, 'packages', 'template-atlas');
    const atlasApp = join(atlasRoot, 'src', 'App.tsx');
    expect(findForbiddenPresentationSpecifiers(
      "import '@anokye-labs/kbexplorer-template-brief';",
      atlasApp,
      atlasRoot,
    )).toEqual(['@anokye-labs/kbexplorer-template-brief']);
    expect(findForbiddenPresentationSpecifiers(
      "import '@anokye-labs/kbexplorer-template-atlas';",
      atlasApp,
      atlasRoot,
    )).toEqual([]);
  });

  it('derives the allowed bare self package from the workspace package root', () => {
    const atlasRoot = join(REPO_ROOT, 'packages', 'template-atlas');
    const atlasApp = join(atlasRoot, 'src', 'App.tsx');
    expect(findForbiddenPresentationSpecifiers(
      "import '@anokye-labs/kbexplorer-template-atlas';",
      atlasApp,
      atlasRoot,
    )).toEqual([]);
    expect(findForbiddenPresentationSpecifiers(
      "import '@anokye-labs/kbexplorer-template-atlas';",
      atlasApp,
      join(atlasRoot, 'src'),
    )).toEqual([]);
  });

  it('allows relative imports from the shared contracts package', () => {
    const atlasRoot = join(REPO_ROOT, 'packages', 'template-atlas');
    const atlasApp = join(atlasRoot, 'src', 'App.tsx');
    expect(findForbiddenPresentationSpecifiers(
      "import type { TemplateDescriptor } from '../../template-contracts/src';",
      atlasApp,
      atlasRoot,
    )).toEqual([]);
  });
});
