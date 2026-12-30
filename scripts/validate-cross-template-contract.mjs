import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ALLOWED_ENGINE_ENTRY_POINTS = ['@anokye-labs/kbexplorer-engine/browser'];

export function getImportSpecifiers(source) {
  const specifiers = [];
  const sourceFile = ts.createSourceFile('imports.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = node => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    }
    if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      node.moduleReference.expression && ts.isStringLiteralLike(node.moduleReference.expression)
    ) {
      specifiers.push(node.moduleReference.expression.text);
    }
    if (ts.isCallExpression(node) && node.arguments.length === 1) {
      const [arg] = node.arguments;
      if (ts.isStringLiteralLike(arg) && (
        node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require')
      )) {
        specifiers.push(arg.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers.filter(Boolean);
}

export function findForbiddenEngineImports(source) {
  return getImportSpecifiers(source).filter(specifier =>
    (specifier === '@anokye-labs/kbexplorer-engine' ||
      specifier.startsWith('@anokye-labs/kbexplorer-engine/')) &&
    !ALLOWED_ENGINE_ENTRY_POINTS.includes(specifier),
  );
}

export function validateFixtureEdges(fixture) {
  const nodeIds = new Set(fixture.nodes.map(node => node.id));
  for (const edge of fixture.edges) {
    if (!nodeIds.has(edge.from)) throw new Error(`Fixture edge source is missing: ${edge.from}`);
    if (!nodeIds.has(edge.to)) throw new Error(`Fixture edge target is missing: ${edge.to}`);
  }
}

function main(args) {
  const templateFlag = args.indexOf('--template');
  const workspace = templateFlag >= 0 ? args[templateFlag + 1] : undefined;
  const key = workspace?.endsWith('atlas')
    ? 'atlas'
    : workspace?.endsWith('brief')
      ? 'brief'
      : workspace?.endsWith('field-guide')
        ? 'field-guide'
        : undefined;

  if (!key) {
    console.error('Usage: node scripts/validate-cross-template-contract.mjs --template <workspace-package>');
    process.exit(1);
  }

  const fixturePath = join(repoRoot, 'packages', 'template-contracts', 'fixtures', 'template-fixture.v1.json');
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
  if (fixture.schemaVersion !== 'kbx.template-fixture.v1') {
    throw new Error(`Unsupported fixture schema: ${fixture.schemaVersion}`);
  }
  if (!fixture.nodes?.length || !fixture.edges?.length) {
    throw new Error('Neutral fixture must contain nodes and edges');
  }
  validateFixtureEdges(fixture);
  if (!fixture.search?.term || !fixture.search.expectedMatch?.length) {
    throw new Error('Neutral fixture must define a keyword search contract');
  }
  for (const state of ['loading', 'ready', 'empty', 'validation-failure']) {
    if (!fixture.states?.[state]?.scenario || !fixture.states[state].expectedBehavior) {
      throw new Error(`Neutral fixture is missing state contract: ${state}`);
    }
  }

  const sourceRoot = join(repoRoot, 'packages', `template-${key}`, 'src');
  if (!existsSync(sourceRoot)) throw new Error(`Template source not found: ${sourceRoot}`);

  function sourceFiles(directory) {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? sourceFiles(path) : (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name) ? [path] : []);
    });
  }

  for (const file of sourceFiles(sourceRoot)) {
    const source = readFileSync(file, 'utf8');
    const forbiddenEngineImports = findForbiddenEngineImports(source);
    if (forbiddenEngineImports.length) {
      throw new Error(`Forbidden Engine imports in ${file}: ${forbiddenEngineImports.join(', ')}`);
    }
    if (source.includes('src/engine') || source.includes('src/representation/targets')) {
      throw new Error(`Presentation boundary violation: ${file}`);
    }
    if (/@anokye-labs\/kbexplorer-template-(?:atlas|brief|field-guide)\/src\//.test(source)) {
      throw new Error(`Sibling-template implementation import: ${file}`);
    }
    if (key !== 'brief' && /\b(?:buildBriefItems|filterBriefItems|getBriefStats|resolvePresentationState)\b/.test(source)) {
      throw new Error(`Template duplicates the Brief domain projection: ${file}`);
    }
  }

  const descriptorPath = join(sourceRoot, 'template.ts');
  const descriptor = readFileSync(descriptorPath, 'utf8');
  if (!descriptor.includes(`key: '${key}'`) || !descriptor.includes(`route: '/${key}'`)) {
    throw new Error(`Template descriptor drift: ${key}`);
  }

  console.log(`Cross-template contract validated for ${key}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
