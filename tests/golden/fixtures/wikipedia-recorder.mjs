import { writeFileSync } from 'node:fs';
import { validateWikipediaFixture } from '../../../scripts/validate-wikipedia-fixture.mjs';

export async function recordWikipedia(titles, outPath, fetchSummary = fetch) {
  const recordings = {};
  for (const title of titles) {
    const encoded = encodeURIComponent(title.replace(/\s+/g, '_'));
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encoded}`;
    const response = await fetchSummary(url);
    const json = response.ok ? await response.json() : null;
    recordings[url] = { ok: response.ok, status: response.status, json };
    console.log(`recorded ${response.status} ${title}`);
  }
  validateWikipediaFixture(recordings);
  writeFileSync(outPath, JSON.stringify(recordings, null, 2) + '\n');
  return recordings;
}
