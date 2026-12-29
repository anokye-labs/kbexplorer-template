import { describe, expect, it } from 'vitest';
import { validateWikipediaFixture } from '../scripts/validate-wikipedia-fixture.mjs';
import { lookupWikipediaSummaryFixture } from '../scripts/wikipedia-summary-route.mjs';

describe('Wikipedia fixture validation', () => {
  it.each([null, false, 0, '', [], 'not an object'])('rejects invalid fixture root %j', (fixture) => {
    expect(() => validateWikipediaFixture(fixture)).toThrow('URL-keyed JSON object');
  });

  it('rejects an invalid or unrecorded response', () => {
    expect(() => validateWikipediaFixture({
      'https://en.wikipedia.org/api/rest_v1/page/summary/Example': {
        ok: true,
        status: 404,
        json: { title: 'Example' },
      },
    })).toThrow('invalid recording');
  });

  it.each([
    { title: 'Example' },
    { title: 'Example', extract: 'Summary' },
    { title: 'Example', extract: 'Summary', content_urls: { desktop: {} } },
  ])('rejects successful responses missing provider-required fields', (json) => {
    expect(() => validateWikipediaFixture({
      'https://en.wikipedia.org/api/rest_v1/page/summary/Example': {
        ok: true,
        status: 200,
        json,
      },
    })).toThrow('invalid recording');
  });

  it.each([204, 205])('rejects bodyless status %i, which cannot replay a summary', (status) => {
    expect(() => validateWikipediaFixture({
      'https://en.wikipedia.org/api/rest_v1/page/summary/Example': {
        ok: true,
        status,
        json: { title: 'Example', extract: 'Summary', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Example' } } },
      },
    })).toThrow('invalid recording');
  });

  it('accepts a successful URL-keyed summary recording', () => {
    const fixture = {
      'https://en.wikipedia.org/api/rest_v1/page/summary/Example': {
        ok: true,
        status: 200,
        json: {
          title: 'Example',
          extract: 'Summary',
          content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Example' } },
        },
      },
    };
    expect(validateWikipediaFixture(fixture)).toBe(fixture);
  });

  it('replays a valid recording stored under a noncanonical URL', () => {
    const entry = {
      ok: true, status: 200,
      json: { title: 'Example page', extract: 'Summary', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Example_page' } } },
    };
    const fixture = validateWikipediaFixture({
      'https://en.wikipedia.org/api/rest_v1/page/summary/Example%20page': entry,
    });
    expect(lookupWikipediaSummaryFixture(fixture, 'https://en.wikipedia.org/api/rest_v1/page/summary/Example_page').entry).toBe(entry);
  });

  it('rejects malformed or conflicting canonical summary keys', () => {
    const entry = {
      ok: true, status: 200,
      json: { title: 'Example', extract: 'Summary', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Example' } } },
    };
    expect(() => validateWikipediaFixture({
      'https://en.wikipedia.org/api/rest_v1/page/summary/Example?unexpected=1': entry,
    })).toThrow();
    expect(() => validateWikipediaFixture({
      'https://en.wikipedia.org/api/rest_v1/page/summary/Example%20page': entry,
      'https://en.wikipedia.org/api/rest_v1/page/summary/Example_page': entry,
    })).toThrow(/canonical URL conflict/i);
  });
});
