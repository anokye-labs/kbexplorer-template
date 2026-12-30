import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ALLOWED_ENGINE_ENTRY_POINTS = ['@anokye-labs/kbexplorer-engine/browser'];
export const ADDITIONAL_ENGINE_ENTRY_POINTS_BY_TEMPLATE = {
  atlas: [
    '@anokye-labs/kbexplorer-engine',
    '@anokye-labs/kbexplorer-engine/sources',
    '@anokye-labs/kbexplorer-engine/store',
  ],
  brief: [],
  'field-guide': [],
};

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
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteralLike(node.argument.literal)) {
      specifiers.push(node.argument.literal.text);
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

export function findForbiddenEngineImports(source, templateKey) {
  const allowedEntryPoints = new Set([
    ...ALLOWED_ENGINE_ENTRY_POINTS,
    ...(templateKey ? ADDITIONAL_ENGINE_ENTRY_POINTS_BY_TEMPLATE[templateKey] ?? [] : []),
  ]);
  return getImportSpecifiers(source).filter(specifier =>
    (specifier === '@anokye-labs/kbexplorer-engine' ||
      specifier.startsWith('@anokye-labs/kbexplorer-engine/')) &&
    !allowedEntryPoints.has(specifier),
  );
}

export function resolveImportSpecifier(fromFile, specifier) {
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
  return candidates.find(candidate => existsSync(candidate)) ?? basePath;
}

export function findForbiddenPresentationSpecifiers(source, fromFile = null, templateRoot = null) {
  return getImportSpecifiers(source).filter(specifier => {
    if (
      specifier === 'src/engine' ||
      specifier.startsWith('src/engine/') ||
      specifier.includes('/src/engine/') ||
      specifier === 'src/representation/targets' ||
      specifier.startsWith('src/representation/targets/') ||
      specifier.includes('/src/representation/targets/')
    ) {
      return true;
    }
    if (specifier.startsWith('@anokye-labs/kbexplorer-template-')) {
      if (specifier === '@anokye-labs/kbexplorer-template-contracts') return false;
      if (templateRoot) {
        const normalizedTemplateRoot = templateRoot.replace(/\\/g, '/');
        const rootName = normalizedTemplateRoot.endsWith('/src')
          ? normalizedTemplateRoot.slice(0, -4).split('/').pop()
          : normalizedTemplateRoot.split('/').pop();
        const templateName = rootName;
        const selfPackage = `@anokye-labs/kbexplorer-${templateName}`;
        if (specifier === selfPackage) return false;
        if (specifier.startsWith(`${selfPackage}/`)) {
          return specifier.includes('/src/') || specifier.includes('/test/');
        }
      }
      return true;
    }
    if (!fromFile || !specifier.startsWith('.')) return false;

    const resolved = resolveImportSpecifier(fromFile, specifier);
    if (templateRoot && resolved.startsWith(templateRoot)) return false;
    if (resolved.startsWith(join(repoRoot, 'src')) && resolved !== join(repoRoot, 'src')) return true;
    if (resolved === join(repoRoot, 'src')) return true;

    const packagesRoot = join(repoRoot, 'packages');
    if (resolved.startsWith(packagesRoot)) {
      const relative = resolved.slice(packagesRoot.length + 1).split(sep).join('/');
      if (relative === 'template-contracts' || relative.startsWith('template-contracts/')) {
        return false;
      }
      const siblingTemplate = relative.startsWith('template-') &&
        templateRoot &&
        !resolved.startsWith(templateRoot);
      return siblingTemplate;
    }
    return false;
  });
}

export function extractTemplateDescriptor(source) {
  const sourceFile = ts.createSourceFile('template.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let descriptor = null;
  const visit = node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'templateDescriptor') {
      if (node.initializer && ts.isObjectLiteralExpression(node.initializer)) descriptor = node.initializer;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (!descriptor) return { key: null, route: null, title: null, summary: null };

  const values = {};
  for (const property of descriptor.properties) {
    if (
      ts.isPropertyAssignment(property) &&
      ts.isIdentifier(property.name) &&
      (ts.isStringLiteralLike(property.initializer) || ts.isNoSubstitutionTemplateLiteral(property.initializer))
    ) {
      values[property.name.text] = property.initializer.text;
    }
  }
  return {
    key: values.key ?? null,
    route: values.route ?? null,
    title: values.title ?? null,
    summary: values.summary ?? null,
  };
}

export function findIdentifierNames(source, names) {
  const sourceFile = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = new Set();
  const visit = node => {
    if (ts.isIdentifier(node) && names.includes(node.text)) found.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...found];
}

export function findForbiddenDomTokens(source, forbiddenTokens = [
  'window',
  'document',
  'HTMLElement',
  'import.meta.env',
]) {
  const sourceFile = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = new Set();
  const isDeclarationName = node => {
    const parent = node.parent;
    if (!parent) return false;
    if (ts.isBindingElement(parent)) {
      if (parent.propertyName && parent.propertyName === node && !ts.isComputedPropertyName(parent.propertyName)) return true;
      if (parent.name === node) return true;
      return false;
    }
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
        ts.isImportEqualsDeclaration(parent)) &&
      parent.name === node
    ) {
      return true;
    }
    return false;
  };
  const visit = node => {
    if (ts.isIdentifier(node) && forbiddenTokens.includes(node.text) && !isDeclarationName(node)) {
      found.add(node.text);
    }
    if (
      forbiddenTokens.includes('import.meta.env') &&
      ts.isPropertyAccessExpression(node) &&
      ts.isMetaProperty(node.expression) &&
      node.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
      node.expression.name.text === 'meta' &&
      node.name.text === 'env'
    ) {
      found.add('import.meta.env');
    }
    if (
      forbiddenTokens.includes('import.meta.env') &&
      ts.isElementAccessExpression(node) &&
      node.expression.getText(sourceFile) === 'import.meta' &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      node.argumentExpression.text === 'env'
    ) {
      found.add('import.meta.env');
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...found];
}

export function validateFixtureEdges(fixture) {
  const nodeIds = new Set(fixture.nodes.map(node => node.id));
  for (const edge of fixture.edges) {
    if (!nodeIds.has(edge.from)) throw new Error(`Fixture edge source is missing: ${edge.from}`);
    if (!nodeIds.has(edge.to)) throw new Error(`Fixture edge target is missing: ${edge.to}`);
  }
}

export function validateFixtureNodes(fixture) {
  if (!fixture.repo?.owner || !fixture.repo.name || !fixture.repo.nodeId) {
    throw new Error('Fixture repository identity is incomplete');
  }
  const nodeIds = new Set(fixture.nodes.map(node => node.id));
  if (nodeIds.size !== fixture.nodes.length) throw new Error('Fixture node ids must be unique');
  if (!nodeIds.has(fixture.repo.nodeId)) throw new Error(`Fixture repository node is missing: ${fixture.repo.nodeId}`);
  for (const node of fixture.nodes) {
    if (!['repo', 'file', 'issue', 'pr'].includes(node.kind)) {
      throw new Error(`Unsupported fixture node kind: ${node.kind}`);
    }
  }
}

export function findFixtureMatches(fixture) {
  const normalized = fixture.search.term.trim().toLocaleLowerCase();
  if (!normalized) return [];
  return fixture.nodes
    .filter(node => [
      node.id,
      node.title,
      node.path ?? '',
      node.searchText ?? '',
    ].join(' ').toLocaleLowerCase().includes(normalized))
    .map(node => node.id);
}

export function validateFixtureSearch(fixture) {
  const actual = findFixtureMatches(fixture);
  const expected = fixture.search.expectedMatch;
  const nodeIds = new Set(fixture.nodes.map(node => node.id));
  for (const id of expected) {
    if (!nodeIds.has(id)) throw new Error(`Fixture search expected match is missing from fixture nodes: ${id}`);
  }
  if (
    actual.length !== expected.length ||
    actual.some(id => !expected.includes(id)) ||
    expected.some(id => !actual.includes(id))
  ) {
    throw new Error(
      `Fixture search "${fixture.search.term}" matches ${actual.join(', ') || 'no nodes'}; expected ${expected.join(', ')}`,
    );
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

  const contractsRoot = join(repoRoot, 'packages', 'template-contracts', 'src');
  for (const file of sourceFiles(contractsRoot)) {
    const source = readFileSync(file, 'utf8');
    const forbiddenDomTokens = findForbiddenDomTokens(source);
    if (forbiddenDomTokens.length) {
      throw new Error(`Forbidden DOM assumptions in ${file}: ${forbiddenDomTokens.join(', ')}`);
    }
  }

  const fixturePath = join(repoRoot, 'packages', 'template-contracts', 'fixtures', 'template-fixture.v1.json');
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
  if (fixture.schemaVersion !== 'kbx.template-fixture.v1') {
    throw new Error(`Unsupported fixture schema: ${fixture.schemaVersion}`);
  }
  if (!fixture.nodes?.length || !fixture.edges?.length) {
    throw new Error('Neutral fixture must contain nodes and edges');
  }
  validateFixtureNodes(fixture);
  validateFixtureEdges(fixture);
  if (!fixture.search?.term || !fixture.search.expectedMatch?.length) {
    throw new Error('Neutral fixture must define a keyword search contract');
  }
  validateFixtureSearch(fixture);
  for (const state of ['loading', 'ready', 'empty', 'validation-failure']) {
    if (!fixture.states?.[state]?.scenario || !fixture.states[state].expectedBehavior) {
      throw new Error(`Neutral fixture is missing state contract: ${state}`);
    }
  }

  const templateRoot = join(repoRoot, 'packages', `template-${key}`);
  const sourceRoot = join(templateRoot, 'src');
  if (!existsSync(sourceRoot)) throw new Error(`Template source not found: ${sourceRoot}`);

  function sourceFiles(directory) {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? sourceFiles(path) : (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name) ? [path] : []);
    });
  }

  for (const file of sourceFiles(sourceRoot)) {
    const source = readFileSync(file, 'utf8');
    const forbiddenEngineImports = findForbiddenEngineImports(source, key);
    if (forbiddenEngineImports.length) {
      throw new Error(`Forbidden Engine imports in ${file}: ${forbiddenEngineImports.join(', ')}`);
    }
    const forbiddenSpecifiers = findForbiddenPresentationSpecifiers(source, file, templateRoot);
    if (forbiddenSpecifiers.length) {
      throw new Error(`Presentation boundary violation in ${file}: ${forbiddenSpecifiers.join(', ')}`);
    }
    if (key !== 'brief') {
      const duplicateNames = findIdentifierNames(
        source,
        ['buildBriefItems', 'filterBriefItems', 'getBriefStats', 'resolvePresentationState'],
      );
      if (duplicateNames.length) {
        throw new Error(`Template duplicates the Brief domain projection in ${file}: ${duplicateNames.join(', ')}`);
      }
    }
  }

  const descriptorPath = join(sourceRoot, 'template.ts');
  const descriptor = readFileSync(descriptorPath, 'utf8');
  const extracted = extractTemplateDescriptor(descriptor);
  if (extracted.key !== key || extracted.route !== `/${key}`) {
    throw new Error(`Template descriptor drift: ${key}`);
  }

  console.log(`Cross-template contract validated for ${key}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
