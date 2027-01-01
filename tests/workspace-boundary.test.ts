import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { PRESENTATION_BOUNDARY_POLICY } from '../packages/template-contracts/src';
import { getImportSpecifiers } from '../scripts/validate-cross-template-contract.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACTS_ROOT = join(REPO_ROOT, 'packages', 'template-contracts', 'src');
const FIELD_GUIDE_ROOT = join(REPO_ROOT, 'packages', 'template-field-guide');
const ENGINE_BROWSER_ENTRY = '@anokye-labs/kbexplorer-engine/browser';
const TEMPLATE_ROOTS = [
  join(REPO_ROOT, 'packages', 'template-atlas'),
  join(REPO_ROOT, 'packages', 'template-brief'),
  FIELD_GUIDE_ROOT,
];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

const toRepoRelative = (filePath: string): string =>
  relative(REPO_ROOT, filePath).split(sep).join('/');

const walkSourceFiles = (root: string): string[] => {
  const files: string[] = [];
  const stack = [root];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;

    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (SOURCE_EXTENSIONS.has(extname(entry.name))) {
        files.push(fullPath);
      }
    }
  }

  return files.sort();
};

const resolveSpecifier = (fromFile: string, specifier: string): string | null => {
  if (!specifier.startsWith('.')) return null;

  const basePath = resolve(dirname(fromFile), specifier);
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    `${basePath}.jsx`,
    `${basePath}.mjs`,
    `${basePath}.cjs`,
    join(basePath, 'index.ts'),
    join(basePath, 'index.tsx'),
    join(basePath, 'index.js'),
    join(basePath, 'index.jsx'),
    join(basePath, 'index.mjs'),
    join(basePath, 'index.cjs'),
  ];

  return candidates.find(candidate => existsSync(candidate) && statSync(candidate).isFile()) ?? null;
};

const templatePackageNameFromRoot = (templateRoot: string): string =>
  `@anokye-labs/kbexplorer-${toRepoRelative(templateRoot).replace('packages/', '')}`;

const isBuildTimeModule = (templateRoot: string, filePath: string): boolean =>
  PRESENTATION_BOUNDARY_POLICY.buildTimeModules.some(name => filePath === join(templateRoot, name));

/** Follows relative imports from `entry`; `visited` stops import cycles. */
const reachesBuildTimeModule = (templateRoot: string, entry: string, visited = new Set<string>()): boolean => {
  if (isBuildTimeModule(templateRoot, entry)) return true;
  if (visited.has(entry) || !SOURCE_EXTENSIONS.has(extname(entry))) return false;
  visited.add(entry);
  return getImportSpecifiers(readFileSync(entry, 'utf8')).some((specifier: string) => {
    const resolved = resolveSpecifier(entry, specifier);
    return resolved !== null && reachesBuildTimeModule(templateRoot, resolved, visited);
  });
};

const isForbiddenTemplateImport = (templateRoot: string, fromFile: string, specifier: string): boolean => {
  if (specifier === 'src/engine' || specifier.startsWith('src/engine/')) return true;
  if (specifier.includes('/src/engine/')) return true;
  if (
    specifier === '@anokye-labs/kbexplorer-engine' ||
    specifier.startsWith('@anokye-labs/kbexplorer-engine/')
  ) {
    if (
      isBuildTimeModule(templateRoot, fromFile) &&
      PRESENTATION_BOUNDARY_POLICY.buildTimeEngineEntryPoints.some(entryPoint => entryPoint === specifier)
    ) return false;
    const additional = Object.entries(PRESENTATION_BOUNDARY_POLICY.additionalEngineEntryPointsByTemplate)
      .find(([key]) => templateRoot === join(REPO_ROOT, 'packages', `template-${key}`))?.[1] ?? [];
    if (additional.some(entryPoint => entryPoint === specifier)) return false;
    return !PRESENTATION_BOUNDARY_POLICY.allowedEngineEntryPoints.some(entryPoint => entryPoint === specifier);
  }

  if (
    specifier.startsWith('@anokye-labs/kbexplorer-template-') &&
    specifier !== '@anokye-labs/kbexplorer-template-contracts'
  ) {
    const selfPackageName = templatePackageNameFromRoot(templateRoot);
    if (specifier === selfPackageName || specifier.startsWith(`${selfPackageName}/`)) {
      if (
        PRESENTATION_BOUNDARY_POLICY.forbiddenTemplateInternalSubpaths.some(token =>
          specifier.includes(token),
        )
      ) {
        return true;
      }
      return false;
    }

    if (
      PRESENTATION_BOUNDARY_POLICY.forbiddenTemplateInternalSubpaths.some(token =>
        specifier.includes(token),
      )
    ) {
      return true;
    }
    return specifier !== '@anokye-labs/kbexplorer-template-contracts';
  }

  const resolved = resolveSpecifier(fromFile, specifier);
  if (!resolved) return false;
  // Browser source must not pull Node-only build code into the bundle.
  if (fromFile.startsWith(join(templateRoot, 'src')) && reachesBuildTimeModule(templateRoot, resolved)) return true;

  const resolvedRelative = toRepoRelative(resolved);
  if (
    PRESENTATION_BOUNDARY_POLICY.forbiddenRootSourcePrefixes.some(
      prefix => resolvedRelative === prefix || resolvedRelative.startsWith(`${prefix}/`),
    )
  ) {
    return true;
  }
  if (resolved.startsWith(templateRoot)) return false;
  if (resolved.startsWith(CONTRACTS_ROOT)) return false;
  if (resolvedRelative.startsWith('src/')) return true;

  for (const candidateTemplateRoot of TEMPLATE_ROOTS) {
    if (candidateTemplateRoot !== templateRoot && resolved.startsWith(candidateTemplateRoot)) {
      return true;
    }
  }

  return false;
};

describe('template workspace dependency boundaries', () => {
  it('keeps the current KBX app and its public dependencies in the Atlas workspace', () => {
    const atlasRoot = TEMPLATE_ROOTS[0];
    const packageJson = JSON.parse(readFileSync(join(atlasRoot, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };

    expect(existsSync(join(atlasRoot, 'index.html'))).toBe(true);
    expect(existsSync(join(atlasRoot, 'canvas.html'))).toBe(true);
    expect(existsSync(join(atlasRoot, 'src', 'App.tsx'))).toBe(true);
    expect(packageJson.dependencies).toMatchObject({
      '@anokye-labs/kbexplorer-core': expect.any(String),
      '@anokye-labs/kbexplorer-engine': expect.any(String),
      '@anokye-labs/kbexplorer-provider-rich-markdown': expect.any(String),
      '@anokye-labs/kbexplorer-view-kit': expect.any(String),
    });
  });

  it('flags browser imports that reach a build-time module indirectly', () => {
    const browserFile = join(FIELD_GUIDE_ROOT, 'src', 'engine.ts');
    expect(isForbiddenTemplateImport(FIELD_GUIDE_ROOT, browserFile, '../vite.config')).toBe(true);

    const root = mkdtempSync(join(tmpdir(), 'boundary-'));
    try {
      mkdirSync(join(root, 'src', 'feature'), { recursive: true });
      writeFileSync(join(root, 'snapshot.ts'), '');
      writeFileSync(join(root, 'src', 'feature', 'index.ts'), "export * from '../../helper';");
      writeFileSync(join(root, 'helper.ts'), "import './loop';");
      writeFileSync(join(root, 'loop.ts'), "import './helper';\nexport const load = () => import('./snapshot');");
      writeFileSync(join(root, 'safe.ts'), "import './safe-loop';");
      writeFileSync(join(root, 'safe-loop.ts'), "import './safe';");
      const source = join(root, 'src', 'App.tsx');

      expect(isForbiddenTemplateImport(root, source, './feature')).toBe(true);
      expect(isForbiddenTemplateImport(root, source, '../safe')).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('flags representative forbidden imports', () => {
    const fieldGuideBuild = join(FIELD_GUIDE_ROOT, 'snapshot.ts');
    expect(isForbiddenTemplateImport(FIELD_GUIDE_ROOT, fieldGuideBuild, '@anokye-labs/kbexplorer-engine/sources')).toBe(false);
    expect(isForbiddenTemplateImport(FIELD_GUIDE_ROOT, join(FIELD_GUIDE_ROOT, 'src', 'engine.ts'), '../snapshot')).toBe(true);
    const atlasRoot = TEMPLATE_ROOTS[0];
    const atlasSourceFile = join(atlasRoot, 'src', 'App.tsx');

    expect(isForbiddenTemplateImport(atlasRoot, atlasSourceFile, '../../../src/engine/index.ts')).toBe(true);
    expect(
      isForbiddenTemplateImport(
        atlasRoot,
        atlasSourceFile,
        '@anokye-labs/kbexplorer-template-brief/src/template',
      ),
    ).toBe(true);
    expect(
      isForbiddenTemplateImport(
        atlasRoot,
        atlasSourceFile,
        '@anokye-labs/kbexplorer-engine/src/internal',
      ),
    ).toBe(true);
    expect(
      isForbiddenTemplateImport(
        atlasRoot,
        atlasSourceFile,
        '@anokye-labs/kbexplorer-engine/sources',
      ),
    ).toBe(false);
    expect(isForbiddenTemplateImport(atlasRoot, atlasSourceFile, '@anokye-labs/kbexplorer-engine')).toBe(false);
    expect(isForbiddenTemplateImport(atlasRoot, atlasSourceFile, '@anokye-labs/kbexplorer-engine/store')).toBe(false);
    expect(isForbiddenTemplateImport(atlasRoot, atlasSourceFile, './template')).toBe(false);
    expect(isForbiddenTemplateImport(FIELD_GUIDE_ROOT, join(FIELD_GUIDE_ROOT, 'src', 'engine.ts'), ENGINE_BROWSER_ENTRY)).toBe(false);
    expect(
      isForbiddenTemplateImport(
        FIELD_GUIDE_ROOT,
        join(FIELD_GUIDE_ROOT, 'src', 'engine.ts'),
        '@anokye-labs/kbexplorer-engine/sources',
      ),
    ).toBe(true);
    expect(
      isForbiddenTemplateImport(
        atlasRoot,
        atlasSourceFile,
        '@anokye-labs/kbexplorer-engine/browser',
      ),
    ).toBe(false);
    expect(
      isForbiddenTemplateImport(
        atlasRoot,
        atlasSourceFile,
        '@anokye-labs/kbexplorer-engine/internal',
      ),
    ).toBe(true);
    for (const templateRoot of TEMPLATE_ROOTS.slice(1)) {
      for (const entryPoint of [
        '@anokye-labs/kbexplorer-engine',
        '@anokye-labs/kbexplorer-engine/sources',
        '@anokye-labs/kbexplorer-engine/store',
      ]) {
        expect(isForbiddenTemplateImport(templateRoot, join(templateRoot, 'src', 'App.tsx'), entryPoint)).toBe(true);
      }
    }
  });

  for (const templateRoot of TEMPLATE_ROOTS) {
    for (const filePath of walkSourceFiles(templateRoot)) {
      it(`${toRepoRelative(filePath)} keeps presentation-only imports`, () => {
        const source = readFileSync(filePath, 'utf8');
        const violations = getImportSpecifiers(source).filter(specifier =>
          isForbiddenTemplateImport(templateRoot, filePath, specifier),
        );
        expect(
          violations,
          `${toRepoRelative(filePath)} has forbidden imports: ${violations.join(', ')}`,
        ).toEqual([]);
      });
    }
  }
});

describe('shared presentation contracts stay DOM-agnostic', () => {
  const forbiddenDomTokens = PRESENTATION_BOUNDARY_POLICY.forbiddenDomTokens;
  const globalDomIdentifiers = new Set(forbiddenDomTokens.filter(token => !token.includes('.')));
  const shouldForbidImportMetaEnv = forbiddenDomTokens.includes('import.meta.env');

  const isDeclarationName = (node: ts.Identifier): boolean => {
    const parent = node.parent;
    if (!parent) return false;

    if (
      (ts.isVariableDeclaration(parent) ||
        ts.isParameter(parent) ||
        ts.isPropertySignature(parent) ||
        ts.isPropertyDeclaration(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isEnumMember(parent) ||
      ts.isMethodDeclaration(parent) ||
        ts.isFunctionDeclaration(parent) ||
        ts.isClassDeclaration(parent) ||
        ts.isInterfaceDeclaration(parent) ||
        ts.isTypeAliasDeclaration(parent) ||
        ts.isTypeParameterDeclaration(parent) ||
        ts.isImportClause(parent) ||
        ts.isImportSpecifier(parent) ||
        ts.isImportEqualsDeclaration(parent) ||
        ts.isBindingElement(parent)) &&
      parent.name === node
    ) {
      return true;
    }

    return false;
  };

  const findDomViolations = (source: string): string[] => {
    const sourceFile = ts.createSourceFile('contracts.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const violations = new Set<string>();

    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) && !isDeclarationName(node)) {
        if (globalDomIdentifiers.has(node.text)) {
          violations.add(node.text);
        }
      }

      if (
        shouldForbidImportMetaEnv &&
        ts.isPropertyAccessExpression(node) &&
        ts.isMetaProperty(node.expression) &&
        node.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
        node.expression.name.text === 'meta' &&
        node.name.text === 'env'
      ) {
        violations.add('import.meta.env');
      }

      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
    return [...violations];
  };

  for (const filePath of walkSourceFiles(CONTRACTS_ROOT)) {
    it(`${toRepoRelative(filePath)} avoids DOM assumptions`, () => {
      const source = readFileSync(filePath, 'utf8');
      const violations = findDomViolations(source);
      expect(violations, `${toRepoRelative(filePath)} uses forbidden DOM tokens: ${violations.join(', ')}`).toEqual([]);
    });
  }
});
