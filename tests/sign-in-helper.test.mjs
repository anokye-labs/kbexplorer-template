import { describe, expect, it, vi } from 'vitest';
import worker, { handleSignIn, readSites } from '../services/sign-in/worker.mjs';

const SITE = 'https://example.github.io/kb/';
const ORIGIN = 'https://example.github.io';
const SECRET = 'app-secret';
const env = { GITHUB_CLIENT_ID: 'app-id', GITHUB_CLIENT_SECRET: SECRET, SITES: `${SITE} http://localhost:5173/` };
const fields = { code: 'the-code', code_verifier: 'the-verifier', redirect_uri: SITE };

const send = (body = fields, { method = 'POST', origin = ORIGIN, path = '/token' } = {}) =>
  new Request(`https://helper.example${path}`, {
    method,
    headers: origin ? { Origin: origin } : {},
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });

const github = answer => vi.fn(async () => Response.json(answer));
const issued = { access_token: 'ghu_x', expires_in: 28800, refresh_token: 'ghr_x', token_type: 'bearer' };

describe('sign-in helper', () => {
  it('adds the secret and returns only the token and its lifetime', async () => {
    const fetchImpl = github(issued);
    const response = await handleSignIn(send(), env, fetchImpl);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ access_token: 'ghu_x', expires_in: 28800 });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(response.headers.get('Cache-Control')).toBe('no-store');

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://github.com/login/oauth/access_token');
    expect(JSON.parse(init.body)).toEqual({ ...fields, client_id: 'app-id', client_secret: SECRET });
  });

  it.each([
    ['another site', { origin: 'https://evil.example' }],
    ['no origin', { origin: '' }],
    ['another site asking first', { origin: 'https://evil.example', method: 'OPTIONS' }],
  ])('refuses %s without calling GitHub', async (_name, options) => {
    const fetchImpl = github(issued);
    const response = await handleSignIn(send(fields, options), env, fetchImpl);
    expect(response.status).toBe(403);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ['another path on the same origin', 'https://example.github.io/other/'],
    ['a listed site on another origin', 'http://localhost:5173/'],
  ])('refuses %s as the return address', async (_name, redirect_uri) => {
    const fetchImpl = github(issued);
    const response = await handleSignIn(send({ ...fields, redirect_uri }), env, fetchImpl);
    expect(response.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('answers the browser\'s check before the call', async () => {
    const response = await handleSignIn(send(fields, { method: 'OPTIONS' }), env, github(issued));
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(response.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type');
  });

  it.each([
    ['not JSON', 'nope'],
    ['null', 'null'],
    ['no verifier', { code: 'c', redirect_uri: SITE }],
    ['a value that is not text', { ...fields, code: 1 }],
    ['too long', { ...fields, code: 'c'.repeat(5000) }],
  ])('refuses a request that is %s', async (_name, body) => {
    const fetchImpl = github(issued);
    const response = await handleSignIn(send(body), env, fetchImpl);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid_request' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('answers only POST /token', async () => {
    expect((await handleSignIn(send(fields, { method: 'GET' }), env, github(issued))).status).toBe(405);
    expect((await handleSignIn(send(fields, { path: '/' }), env, github(issued))).status).toBe(404);
  });

  it.each([
    ['an expired code', { error: 'bad_verification_code' }, 400, 'sign_in_expired'],
    ['a wrong secret', { error: 'incorrect_client_credentials', error_description: SECRET }, 502, 'github_refused'],
    ['an empty answer', null, 502, 'github_refused'],
    ['a token that never expires', { access_token: 'ghu_x' }, 500, 'not_configured'],
  ])('reports %s without passing GitHub\'s answer on', async (_name, answer, status, error) => {
    const response = await handleSignIn(send(), env, github(answer));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error });
  });

  it('reports when GitHub cannot be reached or does not answer in JSON', async () => {
    for (const fetchImpl of [
      vi.fn(async () => { throw new Error('down'); }),
      vi.fn(async () => new Response('<html>')),
    ]) {
      const response = await handleSignIn(send(), env, fetchImpl);
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: 'github_unavailable' });
    }
  });

  it('stops reading a request that is too long', async () => {
    let sent = 0;
    const endless = new ReadableStream({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const request = new Request('https://helper.example/token', {
      method: 'POST', headers: { Origin: ORIGIN }, body: endless, duplex: 'half',
    });
    expect((await handleSignIn(request, env, github(issued))).status).toBe(400);
    expect(sent).toBeLessThan(10);
  });

  it.each([
    ['no secret', { GITHUB_CLIENT_SECRET: undefined }],
    ['no app', { GITHUB_CLIENT_ID: '' }],
  ])('lets the page read the error with %s', async (_name, change) => {
    const broken = { ...env, ...change };
    expect((await worker.fetch(send(fields, { method: 'OPTIONS' }), broken)).status).toBe(204);
    const response = await worker.fetch(send(), broken);
    expect(response.status).toBe(500);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(await response.json()).toEqual({ error: 'not_configured' });
  });

  it.each([
    ['no sites', { SITES: ' ' }],
    ['a site that is not an address', { SITES: 'example.github.io' }],
    ['a site without https', { SITES: 'http://example.com/' }],
    ['another protocol on localhost', { SITES: 'gopher://localhost/' }],
  ])('refuses to run with %s', async (_name, change) => {
    expect(readSites({ ...env, ...change })).toBeNull();
    const response = await worker.fetch(send(), { ...env, ...change });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'not_configured' });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect((await worker.fetch(send(fields, { method: 'OPTIONS' }), { ...env, ...change })).status).toBe(204);
  });

  it('limits how often one address can ask', async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const fetchImpl = github(issued);
    const request = send();
    request.headers.set('CF-Connecting-IP', '192.0.2.1');
    const response = await handleSignIn(request, { ...env, RATE_LIMITER: { limit } }, fetchImpl);
    expect(response.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: '192.0.2.1' });

    expect((await handleSignIn(send(), { ...env, RATE_LIMITER: { limit } }, fetchImpl)).status).toBe(429);
    expect(limit).toHaveBeenLastCalledWith({ key: 'unknown' });

    const broken = { limit: async () => { throw new Error('down'); } };
    const failed = await handleSignIn(send(), { ...env, RATE_LIMITER: broken }, fetchImpl);
    expect(failed.status).toBe(503);
    expect(failed.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
