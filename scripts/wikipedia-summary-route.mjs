export const WIKIPEDIA_SUMMARY_ROUTE =
  'https://en.wikipedia.org/api/rest_v1/page/summary/**';

const SUMMARY_PATH_PREFIX = '/api/rest_v1/page/summary/';

export function canonicalizeWikipediaSummaryUrl(input) {
  const parsed = new URL(input);
  const title = parsed.pathname.slice(SUMMARY_PATH_PREFIX.length);
  if (
    parsed.origin !== 'https://en.wikipedia.org' ||
    !parsed.pathname.startsWith(SUMMARY_PATH_PREFIX) ||
    !title ||
    title.includes('/') ||
    parsed.search ||
    parsed.hash ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error(`Invalid Wikipedia summary URL: ${input}`);
  }

  let decodedTitle;
  try {
    decodedTitle = decodeURIComponent(title);
  } catch {
    throw new Error(`Invalid Wikipedia summary URL: ${input}`);
  }
  const canonicalTitle = encodeURIComponent(decodedTitle.replace(/\s+/g, '_'));
  return `https://en.wikipedia.org${SUMMARY_PATH_PREFIX}${canonicalTitle}`;
}

export function lookupWikipediaSummaryFixture(fixture, input) {
  let url = input;
  try {
    url = canonicalizeWikipediaSummaryUrl(input);
  } catch {
    // Keep unsupported requests visible as missing fixture URLs.
  }
  return { url, entry: fixture[url] };
}

export function routeWikipediaSummaryApi(context, handler) {
  return context.route(WIKIPEDIA_SUMMARY_ROUTE, handler);
}
