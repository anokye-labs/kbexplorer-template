import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createFoundationState, createDefaultStore, getStateKey, resolveActionRequest, validateVariantState } from './contracts.mjs';
import { renderCanvasDocument } from './renderer.mjs';

export async function createBridge({ stateStore = createDefaultStore(), providerId = 'kbx-canvas-foundation', rendererSource, validateState } = {}) {
  const subscribers = new Map();
  const capability = randomBytes(32).toString('base64url');
  const capabilityBytes = Buffer.from(capability);
  let authority;
  let closing = false;

  const isAuthorized = (value) => {
    if (typeof value !== 'string') return false;
    const bytes = Buffer.from(value);
    return bytes.length === capabilityBytes.length && timingSafeEqual(bytes, capabilityBytes);
  };

  const sendEvent = (artifactId, eventName, payload) => {
    const listeners = subscribers.get(artifactId) || [];
    const message = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const writer of listeners) {
      writer.write(message);
    }
  };

  const publishState = (artifactId, nextState) => {
    const resolvedArtifactId = getStateKey(artifactId);
    sendEvent(resolvedArtifactId, 'state', nextState);
    return nextState;
  };

  const server = http.createServer((req, res) => {
    const requestUrl = new URL(req.url, 'http://127.0.0.1');
    const pathname = requestUrl.pathname;
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    const reject = (status, error) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error }));
    };
    const readState = (artifactId) => {
      try {
        const state = stateStore.get(artifactId) ?? createFoundationState({ artifactId, title: 'KBX Canvas' });
        const errors = validateVariantState(validateState, state);
        if (errors.length) throw new Error(`Invalid variant state: ${errors.join('; ')}`);
        return state;
      } catch (error) {
        reject(500, error.message);
        return null;
      }
    };

    if (closing) {
      res.setHeader('connection', 'close');
      reject(503, 'Canvas bridge is shutting down.');
      return;
    }
    if (req.headers.host !== authority) {
      reject(403, 'Invalid bridge host.');
      return;
    }

    if (pathname === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, providerId }));
      return;
    }

    if (pathname === '/variant-renderer.mjs' && req.method === 'GET' && rendererSource !== undefined) {
      if (!isAuthorized(requestUrl.searchParams.get('capability'))) {
        reject(403, 'Unauthorized canvas request.');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      res.end(rendererSource);
      return;
    }

    const canvasMatch = pathname.match(/^\/canvas\/([^/]+)$/);
    if (canvasMatch && req.method === 'GET') {
      if (!isAuthorized(requestUrl.searchParams.get('capability'))) {
        reject(403, 'Unauthorized canvas request.');
        return;
      }
      const artifactId = decodeURIComponent(canvasMatch[1]);
      const state = readState(getStateKey(artifactId));
      if (!state) return;
      const html = renderCanvasDocument(state, { variant: rendererSource !== undefined });
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    const apiMatch = pathname.match(/^\/api\/canvas\/([^/]+)$/);
    if (apiMatch && (req.method === 'GET' || req.method === 'POST')) {
      if (!isAuthorized(req.headers['x-kbx-canvas-token'])) {
        reject(403, 'Unauthorized canvas request.');
        return;
      }
      if (req.method === 'POST' && req.headers.origin !== `http://${authority}`) {
        reject(403, 'Invalid canvas request origin.');
        return;
      }
      if (req.method === 'POST' && req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
        reject(415, 'Canvas updates require application/json.');
        return;
      }
    }
    if (apiMatch && req.method === 'GET') {
      const artifactId = decodeURIComponent(apiMatch[1]);
      const state = readState(getStateKey(artifactId));
      if (!state) return;
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(state));
      return;
    }

    if (apiMatch && req.method === 'POST') {
      const artifactId = decodeURIComponent(apiMatch[1]);
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (chunk) => {
        body += chunk;
      });

      req.on('end', () => {
        let parsed;
        try {
          parsed = body ? JSON.parse(body) : {};
        } catch (error) {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: error.message }));
          return;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Request body must be an object.' }));
          return;
        }

        try {
          const actionName = parsed.action ?? 'set_state';
          const payload = parsed.payload ?? {};
          const result = resolveActionRequest({
            stateStore,
            artifactId,
            action: actionName,
            payload,
            defaultTitle: 'KBX Canvas',
            validateState,
          });

          if (!result.ok) {
            res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, errors: result.errors }));
            return;
          }

          publishState(result.artifactId, result.state);
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(result.state));
        } catch (error) {
          res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: error.message }));
        }
      });
      return;
    }

    const eventMatch = pathname.match(/^\/api\/canvas\/([^/]+)\/events$/);
    if (eventMatch && req.method === 'GET') {
      if (!isAuthorized(requestUrl.searchParams.get('capability'))) {
        reject(403, 'Unauthorized canvas request.');
        return;
      }
      const artifactId = getStateKey(decodeURIComponent(eventMatch[1]));
      const state = readState(artifactId);
      if (!state) return;
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store, no-transform',
        connection: 'keep-alive',
      });
      res.write('retry: 1000\n\n');

      const listeners = subscribers.get(artifactId) ?? [];
      listeners.push(res);
      subscribers.set(artifactId, listeners);

      res.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);

      req.on('close', () => {
        const remaining = (subscribers.get(artifactId) ?? []).filter((writer) => writer !== res);
        subscribers.set(artifactId, remaining);
      });
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  authority = `127.0.0.1:${address.port}`;

  return {
    port: address.port,
    capability,
    server,
    stateStore,
    publishState,
    close: () => new Promise((resolve, reject) => {
      closing = true;
      for (const listeners of subscribers.values()) {
        for (const writer of listeners) {
          try {
            writer.end();
          } catch {
            // ignore closed response streams during shutdown
          }
        }
      }
      subscribers.clear();
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    }),
  };
}
