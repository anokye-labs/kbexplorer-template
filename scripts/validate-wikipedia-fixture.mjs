import { canonicalizeWikipediaSummaryUrl } from './wikipedia-summary-route.mjs';

export function validateWikipediaFixture(fixture) {
  if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) {
    throw new Error('Wikipedia fixture must be a URL-keyed JSON object');
  }
  const canonicalEntries = {};
  const originalUrls = new Map();
  let changed = false;
  for (const [url, entry] of Object.entries(fixture)) {
    if (
      !entry || entry.ok !== true ||
      !Number.isInteger(entry.status) || entry.status < 200 || entry.status >= 300 ||
      entry.status === 204 || entry.status === 205 ||
      !entry.json || typeof entry.json !== 'object' || Array.isArray(entry.json) ||
      typeof entry.json.title !== 'string' ||
      typeof entry.json.extract !== 'string' ||
      typeof entry.json.content_urls?.desktop?.page !== 'string'
    ) {
      throw new Error(`Wikipedia fixture contains an invalid recording for ${url}`);
    }
    const canonicalUrl = canonicalizeWikipediaSummaryUrl(url);
    if (originalUrls.has(canonicalUrl)) {
      throw new Error(
        `Wikipedia fixture canonical URL conflict: ${originalUrls.get(canonicalUrl)} and ${url} both normalize to ${canonicalUrl}`,
      );
    }
    originalUrls.set(canonicalUrl, url);
    canonicalEntries[canonicalUrl] = entry;
    changed ||= canonicalUrl !== url;
  }
  return changed ? canonicalEntries : fixture;
}
