import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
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
