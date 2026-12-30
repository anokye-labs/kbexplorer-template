import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CROSS_TEMPLATE_CONTRACT,
  TEMPLATE_JOURNEYS,
  TEMPLATE_KEYS,
  validateTemplateDescriptor,
  validateTemplateFixture,
  type TemplateDescriptor,
  type TemplateFixture,
  type TemplateKey,
} from '../packages/template-contracts/src';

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

function extractDescriptor(source: string, key: TemplateKey): TemplateDescriptor {
  const routeMatch = source.match(/route:\s*['"`](\/[^'"`]+)['"`]/);
  const titleMatch = source.match(/title:\s*['"`]([^'"`]+)['"`]/);
  const summaryMatch = source.match(/summary:\s*['"`]([^'"`]+)['"`]/);
  return {
    key,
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
      const descriptor = extractDescriptor(readFileSync(descriptorSources[key], 'utf8'), key);
      expect(validateTemplateDescriptor(descriptor), key).toEqual({ valid: true, errors: [] });
    }
  });

  for (const key of targets) {
    it(`${key} consumes only the public presentation boundary`, () => {
      const templateRoot = join(REPO_ROOT, 'packages', `template-${key}`);
      for (const file of sourceFiles(join(templateRoot, 'src'))) {
        const source = readFileSync(file, 'utf8');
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
      'atlas',
    );
    expect(validateTemplateDescriptor({ ...brokenDescriptor, route: '/wrong' }).valid).toBe(false);

    const brokenFixture = structuredClone(fixture);
    brokenFixture.nodes = [];
    expect(validateTemplateFixture(brokenFixture).valid).toBe(false);
  });
});
