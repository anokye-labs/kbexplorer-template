import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Phase 6 / F6 #334 purity guard.
 *
 * Representation modules must remain engine-free. This guard walks the
 * representation source tree and fails if any module resolves an import into the
 * engine boundary.
 */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const REPRESENTATION_ROOT = join(REPO_ROOT, 'src', 'representation');
const FORBIDDEN_REPRESENTATION_IMPORT_PREFIXES = ['src/engine'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

const toRepoRelative = (filePath: string): string =>
  relative(REPO_ROOT, filePath).split(sep).join('/');

const walkSourceFiles = (root: string): string[] => {
  const files: string[] = [];
  const stack = [root];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }

    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') {
        continue;
      }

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
  if (!specifier.startsWith('.')) {
    return null;
  }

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

  return candidates.find(candidate => existsSync(candidate)) ?? null;
};

const getImportSpecifiers = (source: string): string[] => {
  const specifiers: string[] = [];
  const regex = /(?:import|export)\s+(?:[^'"\n]*?\s+from\s+)?['"]([^'"]+)['"]|(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g;

  for (const match of source.matchAll(regex)) {
    specifiers.push(match[1] ?? match[2] ?? '');
  }

  return specifiers.filter(Boolean);
};

const isForbiddenRepresentationImport = (fromFile: string, specifier: string): boolean => {
  const resolved = resolveSpecifier(fromFile, specifier);
  if (!resolved) {
    return false;
  }

  const resolvedRelative = toRepoRelative(resolved);
  return FORBIDDEN_REPRESENTATION_IMPORT_PREFIXES.some(
    prefix => resolvedRelative === prefix || resolvedRelative.startsWith(`${prefix}/`),
  );
};

describe('representation modules are engine-free (F6 #334)', () => {
  for (const filePath of walkSourceFiles(REPRESENTATION_ROOT)) {
    it(`${toRepoRelative(filePath)} has zero import specifiers that resolve into the engine`, () => {
      const source = readFileSync(filePath, 'utf8');
      const violations = getImportSpecifiers(source).filter(specifier =>
        isForbiddenRepresentationImport(filePath, specifier),
      );

      expect(violations, `${toRepoRelative(filePath)} uses forbidden engine imports: ${violations.join(', ')}`).toEqual([]);
    });
  }
});
