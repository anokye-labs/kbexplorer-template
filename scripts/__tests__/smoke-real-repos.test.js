import { describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { checkRepo, createSmokeFetch, freshStats } from '../smoke-real-repos.mjs';

describe('cross-repo smoke transport', () => {
  it('tracks a stalled response body as a GitHub timeout and skips later calls', async () => {
    const stats = freshStats();
    const inflight = new Map();
    const realFetch = vi.fn(async (_url, { signal }) => new Response(new ReadableStream({
      start(controller) {
        signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
      },
    })));
    const fetch = createSmokeFetch(realFetch, () => stats, { timeoutMs: 40, inflight });
    const url = 'https://api.github.com/repos/example/repo';
    const result = fetch(url);

    expect(inflight.size).toBe(1);
    await expect(result).rejects.toThrow(`fetch timed out after 0.04s: ${url}`);
    expect(inflight.size).toBe(0);
    expect(stats.networkErrors).toBe(1);
    expect(stats.apiTimedOut).toBe(url);
    await expect(fetch(`${url}/issues`)).rejects.toThrow('skipped after earlier api.github.com timeout');
    expect(realFetch).toHaveBeenCalledTimes(1);
  });

  it('preserves a completed response for callers', async () => {
    const stats = freshStats();
    const fetch = createSmokeFetch(async () => new Response('{"ok":true}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }), () => stats);
    const response = await fetch('https://api.github.com/repos/example/repo');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(stats.networkErrors).toBe(0);
  });

  it('times out a real HTTP response that stalls after its headers', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.flushHeaders();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const stats = freshStats();
      const realFetch = (_url, init) => globalThis.fetch(`http://127.0.0.1:${server.address().port}/`, init);
      const fetch = createSmokeFetch(realFetch, () => stats, { timeoutMs: 100 });
      const url = 'https://api.github.com/repos/example/repo';
      await expect(fetch(url)).rejects.toThrow(`fetch timed out after 0.1s: ${url}`);
      expect(stats.apiTimedOut).toBe(url);
      expect(stats.networkErrors).toBe(1);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('times out a stalled retryable response body before retrying', async () => {
    const stats = freshStats();
    const realFetch = vi.fn(async (_url, { signal }) => new Response(new ReadableStream({
      start(controller) {
        signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
      },
    }), { status: 503, headers: { 'Retry-After': '0.08' } }));
    const fetch = createSmokeFetch(realFetch, () => stats, { timeoutMs: 30 });
    const url = 'https://api.github.com/repos/example/repo';

    await expect(fetch(url)).rejects.toThrow(`fetch timed out after 0.03s: ${url}`);
    expect(realFetch).toHaveBeenCalledTimes(1);
    expect(stats.apiTimedOut).toBe(url);
    expect(stats.networkErrors).toBe(1);
  });

  it.each([
    [429, { 'Retry-After': '31' }],
    [429, {}],
    [403, { 'Retry-After': '31', 'X-RateLimit-Remaining': '42' }],
    [403, { 'X-RateLimit-Remaining': '0' }],
  ])('counts final GitHub rate-limit response %i as unhealthy', async (status, headers) => {
    const stats = freshStats();
    const fetch = createSmokeFetch(async () => new Response(null, { status, headers }), () => stats, { maxAttempts: 1 });
    expect((await fetch('https://api.github.com/repos/example/repo')).status).toBe(status);
    expect(stats.rateLimited).toBe(1);
    const graph = { nodes: [{ id: 'repo-root' }], edges: [{}] };
    expect(checkRepo(graph, () => 'repo-root', {}, stats).failures).toContain(
      'rate-limited 1× even with a token — increase the budget or trim TARGET_REPOS',
    );
  });

  it('counts an over-cap retry-after without retrying', async () => {
    const stats = freshStats();
    const realFetch = vi.fn(async () => new Response(null, { status: 429, headers: { 'Retry-After': '31' } }));
    const fetch = createSmokeFetch(realFetch, () => stats);
    await fetch('https://api.github.com/repos/example/repo');
    expect(realFetch).toHaveBeenCalledTimes(1);
    expect(stats.rateLimited).toBe(1);
  });

  it('counts a secondary-limit 403 described in the body without retry-after', async () => {
    const stats = freshStats();
    const fetch = createSmokeFetch(async () => Response.json(
      { message: 'You have exceeded a secondary rate limit. Please wait a few minutes.' },
      { status: 403, headers: { 'X-RateLimit-Remaining': '42' } },
    ), () => stats);
    await fetch('https://api.github.com/repos/example/repo');
    expect(stats.rateLimited).toBe(1);
  });

  it('does not count a rate limit that succeeds on retry', async () => {
    const stats = freshStats();
    const realFetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(new Response('ok'));
    const fetch = createSmokeFetch(realFetch, () => stats);
    expect(await (await fetch('https://api.github.com/repos/example/repo')).text()).toBe('ok');
    expect(stats.retries).toBe(1);
    expect(stats.rateLimited).toBe(0);
  });

  it('skips a GitHub retry after a concurrent timeout while retaining third-party retries', async () => {
    const stats = freshStats();
    const githubUrl = 'https://api.github.com/repos/example/repo';
    const stalledUrl = `${githubUrl}/stalled`;
    const thirdPartyUrl = 'https://en.wikipedia.org/test';
    const calls = new Map();
    const realFetch = vi.fn(async (url, { signal }) => {
      calls.set(url, (calls.get(url) || 0) + 1);
      if (url === stalledUrl) {
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      }
      if (calls.get(url) === 1) {
        return new Response(null, { status: 429, headers: { 'Retry-After': '1' } });
      }
      return new Response('ok');
    });
    const fetch = createSmokeFetch(realFetch, () => stats, { timeoutMs: 40 });
    const githubRetry = fetch(githubUrl);
    const thirdPartyRetry = fetch(thirdPartyUrl);
    await vi.waitFor(() => expect(stats.retries).toBe(2));
    await expect(fetch(stalledUrl)).rejects.toThrow('fetch timed out');
    await expect(githubRetry).rejects.toThrow('skipped after earlier api.github.com timeout');
    expect(await (await thirdPartyRetry).text()).toBe('ok');
    expect(calls.get(githubUrl)).toBe(1);
    expect(calls.get(thirdPartyUrl)).toBe(2);
    expect(stats.networkErrors).toBe(2);
  });

  it('does not count third-party rate limits or ordinary GitHub 403s', async () => {
    const stats = freshStats();
    const fetch = createSmokeFetch(async (url) => {
      const isWikipedia = new URL(url).hostname === 'en.wikipedia.org';
      return new Response(null, {
        status: isWikipedia ? 429 : 403,
        headers: isWikipedia ? { 'Retry-After': '31' } : {},
      });
    }, () => stats);
    await fetch('https://en.wikipedia.org/test');
    await fetch('https://api.github.com/repos/example/repo');
    expect(stats.rateLimited).toBe(0);
  });
});
