import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import ts from 'typescript';

const workspaceRoot = process.cwd();
const templateKeys = ['atlas', 'brief', 'field-guide'];
const targets = process.argv.slice(2);
const selectedKeys = targets.length > 0
  ? targets.map(value => value.replace(/^template-/, ''))
  : templateKeys;

function sourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(absolute);
    return /\.(?:ts|tsx)$/.test(entry.name) ? [absolute] : [];
  });
}

function moduleSpecifiers(file) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const specifiers = [];
  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length === 1
      && ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return specifiers;
}

function resolveRelative(file, specifier) {
  if (!specifier.startsWith('.')) return null;
  const base = path.resolve(path.dirname(file), specifier);
  if (fs.existsSync(base) && fs.statSync(base).isDirectory()) return base;
  for (const suffix of ['.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx']) {
    if (fs.existsSync(base + suffix)) return path.resolve(base + suffix);
  }
  return path.resolve(base);
}

const failures = [];
for (const key of selectedKeys) {
  if (!templateKeys.includes(key)) {
    failures.push(`unknown template key: ${key}`);
    continue;
  }
  const packageRoot = path.join(workspaceRoot, 'packages', `template-${key}`);
  const sourceRoot = path.join(packageRoot, 'src');
  if (!fs.existsSync(sourceRoot)) {
    failures.push(`missing source root: ${path.relative(workspaceRoot, sourceRoot)}`);
    continue;
  }

  for (const file of sourceFiles(sourceRoot)) {
    for (const specifier of moduleSpecifiers(file)) {
      if (
        specifier === '@anokye-labs/kbexplorer-engine'
        || specifier.startsWith('@anokye-labs/kbexplorer-engine/')
        || specifier === '@anokye-labs/kbexplorer-representation'
        || specifier.startsWith('@anokye-labs/kbexplorer-representation/')
      ) {
        if (specifier !== '@anokye-labs/kbexplorer-engine/browser') {
          failures.push(`${path.relative(workspaceRoot, file)}: forbidden Engine import ${specifier}`);
        }
      }

      if (
        specifier === '@anokye-labs/kbexplorer-template-atlas'
        || specifier.startsWith('@anokye-labs/kbexplorer-template-atlas/')
        || specifier === '@anokye-labs/kbexplorer-template-brief'
        || specifier.startsWith('@anokye-labs/kbexplorer-template-brief/')
        || specifier === '@anokye-labs/kbexplorer-template-field-guide'
        || specifier.startsWith('@anokye-labs/kbexplorer-template-field-guide/')
      ) {
        failures.push(`${path.relative(workspaceRoot, file)}: forbidden sibling-template import ${specifier}`);
      }

      const relative = resolveRelative(file, specifier);
      if (relative) {
        const contractRoot = path.resolve(workspaceRoot, 'packages', 'template-contracts');
        if (relative.startsWith(contractRoot + path.sep)) continue;
        for (const siblingKey of templateKeys) {
          const siblingRoot = path.resolve(workspaceRoot, 'packages', `template-${siblingKey}`);
          if (siblingKey !== key && relative.startsWith(siblingRoot + path.sep)) {
            failures.push(`${path.relative(workspaceRoot, file)}: forbidden sibling implementation import ${specifier}`);
          }
        }
        if (
          relative.includes(`${path.sep}src${path.sep}engine${path.sep}`)
          || relative.includes(`${path.sep}src${path.sep}representation${path.sep}targets${path.sep}`)
        ) {
          failures.push(`${path.relative(workspaceRoot, file)}: forbidden root implementation import ${specifier}`);
        }
      }

      if (specifier.startsWith('packages/template-')) {
        failures.push(`${path.relative(workspaceRoot, file)}: forbidden workspace implementation import ${specifier}`);
      }
    }
  }
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}

console.log(`Validated presentation boundaries for: ${selectedKeys.join(', ')}`);
