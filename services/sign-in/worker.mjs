/**
 * Finishes "Sign in with GitHub" for KBX sites.
 *
 * GitHub needs the app's secret to turn a sign-in code into a token, and its
 * token address does not accept calls from a page on another site. This service
 * adds the secret and returns the token. It stores and logs nothing.
 *
 * It uses only the web platform's Request, Response and fetch, so the same
 * handler can run on any host that provides them.
 */

const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_TIMEOUT_MS = 10_000;
const MAX_BODY_CHARS = 4096;

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ clientId: string, clientSecret: string, sites: Set<string>, origins: Set<string> } | null}
 */
export function readSettings(env) {
  const clientId = env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = env.GITHUB_CLIENT_SECRET?.trim();
  const sites = (env.SITES ?? '').split(/[\s,]+/).filter(Boolean);
  if (!clientId || !clientSecret || sites.length === 0) return null;

  const origins = new Set();
  for (const site of sites) {
    if (!URL.canParse(site)) return null;
    const { protocol, hostname, origin } = new URL(site);
    if (protocol !== 'https:' && hostname !== 'localhost') return null;
    origins.add(origin);
  }
  return { clientId, clientSecret, sites: new Set(sites), origins };
}

/**
 * @param {Request} request
 * @param {Record<string, string | undefined>} env
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Response>}
 */
export async function handleSignIn(request, env, fetchImpl = fetch) {
  const settings = readSettings(env);
  if (!settings) return reply(500, { error: 'not_configured' });

  const origin = request.headers.get('Origin') ?? '';
  if (!settings.origins.has(origin)) return reply(403, { error: 'site_not_allowed' });

  if (new URL(request.url).pathname !== '/token') return reply(404, { error: 'not_found' }, origin);
  if (request.method === 'OPTIONS') return preflight(origin);
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' }, origin);

  const body = await readBody(request);
  if (!body) return reply(400, { error: 'invalid_request' }, origin);
  // Sites can share an origin, as on github.io, so the full address is checked too.
  if (!settings.sites.has(body.redirect_uri) || new URL(body.redirect_uri).origin !== origin) {
    return reply(403, { error: 'site_not_allowed' }, origin);
  }

  let answer;
  try {
    const response = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: settings.clientId,
        client_secret: settings.clientSecret,
        code: body.code,
        code_verifier: body.code_verifier,
        redirect_uri: body.redirect_uri,
      }),
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    });
    answer = await response.json();
  } catch {
    return reply(502, { error: 'github_unavailable' }, origin);
  }

  // GitHub reports a refused code with status 200 and an `error` field.
  if (answer?.error === 'bad_verification_code') return reply(400, { error: 'sign_in_expired' }, origin);
  if (typeof answer?.access_token !== 'string') return reply(502, { error: 'github_refused' }, origin);
  // The app must issue tokens that expire. One that doesn't is a setup mistake.
  if (!Number.isFinite(answer.expires_in)) return reply(500, { error: 'not_configured' }, origin);

  // The refresh token is dropped: it would outlive the session by months.
  return reply(200, { access_token: answer.access_token, expires_in: answer.expires_in }, origin);
}

/** @param {Request} request */
async function readBody(request) {
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return null;
    const { code, code_verifier, redirect_uri } = JSON.parse(text);
    const complete = [code, code_verifier, redirect_uri].every(v => typeof v === 'string' && v !== '');
    return complete ? { code, code_verifier, redirect_uri } : null;
  } catch {
    return null;
  }
}

/** @param {string} origin */
function preflight(origin) {
  return new Response(null, {
    status: 204,
    headers: {
      ...corsHeaders(origin),
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    },
  });
}

/** @param {string} origin */
function corsHeaders(origin) {
  return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
}

/**
 * @param {number} status
 * @param {Record<string, unknown>} body
 * @param {string} [origin] Set only for a site on the list.
 */
function reply(status, body, origin) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...(origin ? corsHeaders(origin) : { Vary: 'Origin' }) },
  });
}

export default {
  /**
   * @param {Request} request
   * @param {Record<string, string | undefined>} env
   */
  fetch: (request, env) => handleSignIn(request, env),
};
