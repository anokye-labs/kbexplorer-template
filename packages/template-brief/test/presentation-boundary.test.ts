import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PRESENTATION_BOUNDARY_POLICY } from '../../template-contracts/src/index';

const sourceRoot = fileURLToPath(new URL('../src/', import.meta.url));
const forbiddenImports = [
  /@anokye-labs\/kbexplorer-template-(?:atlas|field-guide)\/src\//,
  /(?:^|\/)src\/(?:engine|representation\/targets)(?:\/|['"])/,
];
const engineImportPattern = /(?:from\s+|import\s*)['"](@anokye-labs\/kbexplorer-engine[^'"]*)['"]/g;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe('clean-room presentation boundary', () => {
  it('does not import Engine internals or another template implementation', () => {
    const files = sourceFiles(sourceRoot);
    const engineImports = new Set<string>();
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(engineImportPattern)) {
        engineImports.add(match[1]);
      }
      for (const pattern of forbiddenImports) {
        expect(source, file).not.toMatch(pattern);
      }
    }
    for (const entry of engineImports) {
      expect(PRESENTATION_BOUNDARY_POLICY.allowedEngineEntryPoints).toContain(entry);
    }
  });
});
