import { readFile } from 'node:fs/promises';
import { createBridge } from './src/http-server.mjs';
import { createCanvasProvider } from './src/provider.mjs';
import { createPersistentStore } from './src/store.mjs';

/**
 * Version 1 public adapter. Variant code is trusted extension code.
 */
export async function createCanvasFoundation({ id, displayName, description, rendererPath, validateState }) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error('A stable canvas variant id is required.');
  }
  if (typeof rendererPath !== 'string' || typeof validateState !== 'function') {
    throw new Error('A renderer path and state validator are required.');
  }
  const rendererSource = await readFile(rendererPath, 'utf8');
  const stateStore = createPersistentStore({ namespace: `kbx-canvas-variant-${id}` });
  const bridge = await createBridge({ stateStore, providerId: id, rendererSource, validateState });
  const provider = createCanvasProvider({ id, displayName, description, bridge, stateStore, validateState });
  return { provider, close: bridge.close };
}
