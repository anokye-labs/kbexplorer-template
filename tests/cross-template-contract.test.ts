import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CROSS_TEMPLATE_CONTRACT,
  PRESENTATION_BOUNDARY_POLICY,
  TEMPLATE_JOURNEYS,
  TEMPLATE_KEYS,
  validateTemplateDescriptor,
  validateTemplateFixture,
  type TemplateDescriptor,
  type TemplateFixture,
  type TemplateKey,
} from '../packages/template-contracts/src';
import {
  ALLOWED_ENGINE_ENTRY_POINTS,
  findForbiddenEngineImports,
  validateFixtureEdges,
} from '../scripts/validate-cross-template-contract.mjs';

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
  const keyMatch = source.match(/key:\s*['"`]([^'"`]+)['"`]/);
  const routeMatch = source.match(/route:\s*['"`](\/[^'"`]+)['"`]/);
  const titleMatch = source.match(/title:\s*['"`]([^'"`]+)['"`]/);
  const summaryMatch = source.match(/summary:\s*['"`]([^'"`]+)['"`]/);
  return {
    key: (keyMatch?.[1] ?? '') as TemplateKey,
    route: (routeMatch?.[1] ?? '') as `/${string}`,
    title: titleMatch?.[1] ?? '',
    summary: summaryMatch?.[1] ?? '',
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

  for (const key of targets) {
    it(`${key} consumes only the public presentation boundary`, () => {
      const templateRoot = join(REPO_ROOT, 'packages', `template-${key}`);
      for (const file of sourceFiles(join(templateRoot, 'src'))) {
        const source = readFileSync(file, 'utf8');
        expect(findForbiddenEngineImports(source), `${file} imports non-public Engine entry points`).toEqual([]);
        expect(source, `${file} imports root Engine internals`).not.toContain('src/engine');
        expect(source, `${file} imports root representation targets`).not.toContain('src/representation/targets');
        expect(source, `${file} imports sibling template source`).not.toMatch(
          /@anokye-labs\/kbexplorer-template-(?:atlas|brief|field-guide)\/src\//,
        );
      }
    });

    it(`${key} does not duplicate another template's domain projection`, () => {
      const templateRoot = join(REPO_ROOT, 'packages', `template-${key}`);
      for (const file of sourceFiles(join(templateRoot, 'src'))) {
        const source = readFileSync(file, 'utf8');
        if (key !== 'brief') {
          expect(source, `${file} copied the Brief domain projection`).not.toMatch(
            /\b(?:buildBriefItems|filterBriefItems|getBriefStats|resolvePresentationState)\b/,
          );
        }
      }
    });
  }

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

  it('rejects non-public Engine imports in standalone validation', () => {
    expect(ALLOWED_ENGINE_ENTRY_POINTS).toEqual(PRESENTATION_BOUNDARY_POLICY.allowedEngineEntryPoints);
    for (const source of [
      "import x from '@anokye-labs/kbexplorer-engine/internal'",
      "export * from '@anokye-labs/kbexplorer-engine/internal'",
      "import('@anokye-labs/kbexplorer-engine/internal')",
      "require('@anokye-labs/kbexplorer-engine/internal')",
      "import x = require('@anokye-labs/kbexplorer-engine/internal')",
      "import x from '@anokye-labs/kbexplorer-engine'",
    ]) {
      expect(findForbiddenEngineImports(source)).toHaveLength(1);
    }
    expect(findForbiddenEngineImports("import x from '@anokye-labs/kbexplorer-engine/browser'")).toEqual([]);
    expect(findForbiddenEngineImports("// import '@anokye-labs/kbexplorer-engine/internal'")).toEqual([]);
  });
});
