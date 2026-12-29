/**
 * Phase 0 / T0.1+T0.2 — record the external Wikipedia summaries the
 * `WikipediaProvider` fetches, so the golden builds are hermetic.
 *
 * The provider hits `en.wikipedia.org/api/rest_v1/page/summary/<title>` per
 * article in the resolved content config (`config.yaml`, then `config.yml`,
 * then root `config.yaml`). We replicate its URL construction exactly, fetch
 * each once (requires network — run intentionally, not in CI), and record
 * `url → { ok, status, json }` into `wikipedia.json`. The golden tests then mock
 * `globalThis.fetch` to replay these recordings; an unrecorded URL throws, which
 * keeps the tests hermetic and surfaces drift.
 *
 * Run: `node tests/golden/fixtures/record-wikipedia.mjs`
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readWikipediaConfig } from './wikipedia-config.mjs';
import { recordWikipedia } from './wikipedia-recorder.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const configDirectory = join(here, '../../../content');
const outPath = join(here, 'wikipedia.json');

const config = readWikipediaConfig(configDirectory);
const titles = [];
for (const provider of config.providers ?? []) {
  if (provider.type !== 'wikipedia') continue;
  for (const article of provider.options?.articles ?? []) titles.push(article.title);
}

const recordings = await recordWikipedia(titles, outPath);
console.log(`wrote ${outPath}: ${Object.keys(recordings).length} summaries`);
