import { readFileSync, writeFileSync } from 'node:fs';
import { validateWikipediaFixture } from '../../../scripts/validate-wikipedia-fixture.mjs';

export async function recordWikipedia(titles, outPath, fetchSummary = fetch) {
  const urls = titles.map((title) =>
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, '_'))}`);
  return recordUrls(urls, outPath, {}, fetchSummary);
}

export async function recordWikipediaUrls(urls, outPath, fetchSummary = fetch) {
  const existing = validateWikipediaFixture(JSON.parse(readFileSync(outPath, 'utf8')));
  return recordUrls(urls, outPath, existing, fetchSummary);
}

async function recordUrls(urls, outPath, recordings, fetchSummary) {
  for (const url of urls) {
    const parsed = new URL(url);
    if (parsed.origin !== 'https://en.wikipedia.org' ||
        !parsed.pathname.startsWith('/api/rest_v1/page/summary/') ||
        parsed.search || parsed.hash || parsed.username || parsed.password) {
      throw new Error(`Invalid Wikipedia summary URL: ${url}`);
    }
    const response = await fetchSummary(url);
    const json = response.ok ? await response.json() : null;
    recordings[url] = { ok: response.ok, status: response.status, json };
    console.log(`recorded ${response.status} ${url}`);
  }
  validateWikipediaFixture(recordings);
  writeFileSync(outPath, JSON.stringify(recordings, null, 2) + '\n');
  return recordings;
}
