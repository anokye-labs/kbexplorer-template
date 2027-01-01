#!/usr/bin/env node
/**
 * generate-icon-manifest.js — Scans the fluentui-system-icons submodule
 * and produces a JSON manifest of all icon families with metadata and SVG paths.
 *
 * Output: packages/template-atlas/src/generated/icon-manifest.json
 *
 * The committed manifest decides which families are included. A run refreshes
 * those and lists any others it skipped. To add families, pass their names:
 *
 *   node scripts/generate-icon-manifest.js --add "Access Time" --add Airplane
 */
import { readFileSync, readdirSync, existsSync, writeFileSync, statSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const assetsDir = resolve(root, 'fluentui-system-icons', 'assets')
const outPath = resolve(root, 'packages', 'template-atlas', 'src', 'generated', 'icon-manifest.json')

if (!existsSync(assetsDir)) {
  console.error('[icons] fluentui-system-icons/assets not found')
  process.exit(1)
}

const toId = (name) => name.toLowerCase().replace(/\s+/g, '-')

const { values } = parseArgs({ options: { add: { type: 'string', multiple: true, default: [] } } })
const previousManifest = JSON.parse(readFileSync(outPath, 'utf8'))
const previousById = new Map(previousManifest.families.map((family) => [family.id, family]))
const included = new Set([
  ...previousManifest.families.map((f) => f.id),
  ...values.add.map(toId),
])
const skipped = []
const missingSvgs = []

console.log('[icons] Scanning icon families...')

const families = []

for (const dir of readdirSync(assetsDir)) {
  const familyDir = join(assetsDir, dir)
  if (!statSync(familyDir).isDirectory()) continue

  const metaPath = join(familyDir, 'metadata.json')
  if (!existsSync(metaPath)) continue

  if (!included.has(toId(dir))) {
    skipped.push(dir)
    continue
  }

  try {
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'))

    // Find available SVGs
    const svgDir = join(familyDir, 'SVG')
    const svgs = []
    if (existsSync(svgDir)) {
      for (const f of readdirSync(svgDir)) {
        if (f.endsWith('.svg')) {
          const match = f.match(/ic_fluent_.*?_(\d+)_(regular|filled)\.svg/)
          if (match) {
            svgs.push({
              size: parseInt(match[1]),
              style: match[2],
              file: f,
            })
          }
        }
      }
    }

    // Read the 24px regular SVG as the representative
    const repr = svgs.find(s => s.size === 24 && s.style === 'regular')
      || svgs.find(s => s.style === 'regular')
      || svgs[0]

    let svgContent = null
    if (repr) {
      svgContent = readFileSync(join(svgDir, repr.file), 'utf8')
    }

    const previousSvg = previousById.get(toId(dir))?.svg
    if (
      typeof previousSvg === 'string'
      && previousSvg.trim().length > 0
      && (typeof svgContent !== 'string' || svgContent.trim().length === 0)
    ) {
      missingSvgs.push(toId(dir))
    }

    families.push({
      id: toId(dir),
      name: meta.name || dir,
      description: meta.description || '',
      metaphors: meta.metaphor || [],
      sizes: (meta.size || []).sort((a, b) => a - b),
      styles: meta.style || [],
      variantCount: svgs.length,
      svg: svgContent,
    })
  } catch {
    // skip malformed entries
  }
}

// The next run reads this list, so a family lost here would stay lost.
const found = new Set(families.map((f) => f.id))
const missing = [...included].filter((id) => !found.has(id))
if (missing.length) {
  console.error(`[icons] Could not read: ${missing.join(', ')}. The manifest was not changed.`)
  console.error('[icons] If Fluent dropped an icon, delete its entry from the manifest and run again.')
  process.exit(1)
}

if (missingSvgs.length) {
  console.error(`[icons] Missing SVG: ${missingSvgs.join(', ')}. The manifest was not changed.`)
  process.exit(1)
}

// Sort alphabetically
families.sort((a, b) => a.name.localeCompare(b.name))

// Group into categories by first letter
const manifest = {
  totalFamilies: families.length,
  totalVariants: families.reduce((sum, f) => sum + f.variantCount, 0),
  families,
}

writeFileSync(outPath, JSON.stringify(manifest, null, 2))
console.log(`[icons] Written ${families.length} families to ${outPath}`)
if (skipped.length) {
  console.log(`[icons] Skipped ${skipped.length} families not in the manifest: ${skipped.join(', ')}`)
}
