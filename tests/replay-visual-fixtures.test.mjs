import { describe, expect, it } from 'vitest';
import { PAGES_BADGE_URL, replayPagesBadge } from '../scripts/replay-visual-fixtures.mjs';

describe('visual fixture replay', () => {
  it('serves the committed Pages badge locally', async () => {
    let registeredUrl;
    let handler;
    await replayPagesBadge({
      route: async (url, routeHandler) => {
        registeredUrl = url;
        handler = routeHandler;
      },
    }, '<svg />');

    let response;
    await handler({ fulfill: async (options) => { response = options; } });
    expect(registeredUrl).toBe(PAGES_BADGE_URL);
    expect(response).toEqual({
      status: 200,
      contentType: 'image/svg+xml',
      body: '<svg />',
    });
  });
});
