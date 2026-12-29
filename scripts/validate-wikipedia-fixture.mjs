export function validateWikipediaFixture(fixture) {
  if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) {
    throw new Error('Wikipedia fixture must be a URL-keyed JSON object');
  }
  for (const [url, entry] of Object.entries(fixture)) {
    if (
      !url.startsWith('https://en.wikipedia.org/api/rest_v1/page/summary/') ||
      !entry || entry.ok !== true ||
      !Number.isInteger(entry.status) || entry.status < 200 || entry.status >= 300 ||
      !entry.json || typeof entry.json !== 'object' || Array.isArray(entry.json) ||
      typeof entry.json.title !== 'string' ||
      typeof entry.json.extract !== 'string' ||
      typeof entry.json.content_urls?.desktop?.page !== 'string'
    ) {
      throw new Error(`Wikipedia fixture contains an invalid recording for ${url}`);
    }
  }
  return fixture;
}
