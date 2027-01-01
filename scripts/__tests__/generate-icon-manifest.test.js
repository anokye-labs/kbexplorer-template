import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'generate-icon-manifest.js');
let root;
let manifest;

function addFamily(name) {
  const svg = join(root, 'fluentui-system-icons', 'assets', name, 'SVG');
  mkdirSync(svg, { recursive: true });
  writeFileSync(join(svg, '..', 'metadata.json'), JSON.stringify({ name, size: [24], style: ['Regular'] }));
  writeFileSync(join(svg, 'ic_fluent_icon_24_regular.svg'), `<svg id="${name}"/>`);
}

const run = (...args) =>
  execFileSync(process.execPath, [join(root, 'scripts', 'generate-icon-manifest.js'), ...args], { encoding: 'utf8' });
const names = () => JSON.parse(readFileSync(manifest, 'utf8')).families.map((f) => f.name);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'icon-manifest-'));
  manifest = join(root, 'packages', 'template-atlas', 'src', 'generated', 'icon-manifest.json');
  mkdirSync(join(root, 'scripts'));
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  cpSync(source, join(root, 'scripts', 'generate-icon-manifest.js'));
  mkdirSync(dirname(manifest), { recursive: true });
  writeFileSync(manifest, JSON.stringify({ families: [{ id: 'access-time' }] }));
  addFamily('Access Time');
  addFamily('Brand Logo');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('generate-icon-manifest', () => {
  it('refreshes families in the manifest and reports the ones it skips', () => {
    expect(run()).toContain('Skipped 1 families not in the manifest: Brand Logo');
    expect(names()).toEqual(['Access Time']);
  });

  it('includes a new family only when it is named with --add', () => {
    run('--add', 'Brand Logo');
    expect(names()).toEqual(['Access Time', 'Brand Logo']);
  });

  it('fails and leaves the manifest alone when a listed family cannot be read', () => {
    writeFileSync(join(root, 'fluentui-system-icons', 'assets', 'Access Time', 'metadata.json'), '{');
    const before = readFileSync(manifest, 'utf8');
    expect(() => run()).toThrow(/Could not read: access-time/);
    expect(readFileSync(manifest, 'utf8')).toBe(before);
  });

  it('fails and leaves the manifest alone when a populated SVG disappears', () => {
    writeFileSync(manifest, JSON.stringify({ families: [{ id: 'access-time', svg: '<svg>existing</svg>' }] }));
    rmSync(join(root, 'fluentui-system-icons', 'assets', 'Access Time', 'SVG'), { recursive: true, force: true });
    const before = readFileSync(manifest, 'utf8');
    expect(() => run()).toThrow(/Missing SVG: access-time/);
    expect(readFileSync(manifest, 'utf8')).toBe(before);
  });

  it('preserves a family that already has a null SVG', () => {
    writeFileSync(manifest, JSON.stringify({ families: [{ id: 'access-time', svg: null }] }));
    rmSync(join(root, 'fluentui-system-icons', 'assets', 'Access Time', 'SVG'), { recursive: true, force: true });
    expect(run()).toContain('[icons] Written');
    expect(JSON.parse(readFileSync(manifest, 'utf8')).families[0].svg).toBeNull();
  });
});
