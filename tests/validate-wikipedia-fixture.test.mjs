import { describe, expect, it } from 'vitest';
import { validateWikipediaFixture } from '../scripts/validate-wikipedia-fixture.mjs';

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
});
