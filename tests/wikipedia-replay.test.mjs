import { expect, it } from 'vitest';
import {
  lookupWikipediaSummaryFixture,
  routeWikipediaSummaryApi,
} from '../scripts/wikipedia-summary-route.mjs';

it('routes Wikipedia summary API requests without matching unrelated Wikipedia assets', async () => {
  const routes = [];
  const context = {
    route: async (pattern, handler) => routes.push({ pattern, handler }),
  };

  await routeWikipediaSummaryApi(context, () => {});

  expect(routes).toHaveLength(1);
  expect(routes[0].pattern).toBe('https://en.wikipedia.org/api/rest_v1/page/summary/**');
});

it('matches normalized browser summary URLs to canonical fixture keys', () => {
  const entry = { ok: true, status: 200, json: { title: 'Example page' } };
  const fixture = {
    'https://en.wikipedia.org/api/rest_v1/page/summary/Example_page': entry,
  };

  expect(lookupWikipediaSummaryFixture(
    fixture,
    'https://en.wikipedia.org/api/rest_v1/page/summary/Example%20page',
  )).toEqual({
    url: 'https://en.wikipedia.org/api/rest_v1/page/summary/Example_page',
    entry,
  });
});
