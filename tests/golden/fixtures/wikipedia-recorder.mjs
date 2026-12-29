import { readFileSync, writeFileSync } from 'node:fs';
import { validateWikipediaFixture } from '../../../scripts/validate-wikipedia-fixture.mjs';
import { canonicalizeWikipediaSummaryUrl } from '../../../scripts/wikipedia-summary-route.mjs';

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
  const canonicalRecordings = {};
  const originalUrlsByCanonical = new Map();
  for (const [url, entry] of Object.entries(recordings)) {
    const canonicalUrl = canonicalizeWikipediaSummaryUrl(url);
    const originalUrl = originalUrlsByCanonical.get(canonicalUrl);
    if (originalUrl) {
      throw new Error(
        `Wikipedia fixture canonical URL conflict: ${originalUrl} and ${url} both normalize to ${canonicalUrl}`,
      );
    }
    originalUrlsByCanonical.set(canonicalUrl, url);
    canonicalRecordings[canonicalUrl] = entry;
  }
  for (const input of urls) {
    const url = canonicalizeWikipediaSummaryUrl(input);
    if (Object.hasOwn(canonicalRecordings, url)) continue;
    const response = await fetchSummary(url);
    const json = response.ok ? await response.json() : null;
    canonicalRecordings[url] = { ok: response.ok, status: response.status, json };
    console.log(`recorded ${response.status} ${url}`);
  }
  validateWikipediaFixture(canonicalRecordings);
  writeFileSync(outPath, JSON.stringify(canonicalRecordings, null, 2) + '\n');
  return canonicalRecordings;
}
