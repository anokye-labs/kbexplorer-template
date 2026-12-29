import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { CANVAS_VERSION, getActionInputSchema, getStateKey, validateAgainstSchema } from './contracts.mjs';

function stateFilename(artifactId) {
  const digest = createHash('sha256').update(artifactId).digest('hex');
  return `${digest}.json`;
}

export function createPersistentStore({ namespace = 'kbx-canvas-foundation' } = {}) {
  if (!/^[a-zA-Z0-9_-]+$/.test(namespace)) {
    throw new Error('Invalid canvas store namespace.');
  }
  const states = new Map();
  let directory;
  let sessionId;
  let initialization;

  states.initialize = async (session) => {
    if (!session?.sessionId) {
      throw new Error('Canvas persistence requires a host session.');
    }
    if (sessionId && sessionId !== session.sessionId) {
      throw new Error('Canvas state store cannot be shared between sessions.');
    }
    sessionId = session.sessionId;
    if (!initialization) {
      initialization = (async () => {
        const workspacePath = session.workspacePath ?? (await session.rpc.workspaces.getWorkspace()).path;
        if (typeof workspacePath !== 'string' || !isAbsolute(workspacePath)) {
          throw new Error('Canvas persistence requires a local session workspace.');
        }
        const nextDirectory = join(workspacePath, 'files', namespace);
        mkdirSync(nextDirectory, { recursive: true });
        directory = nextDirectory;
      })().catch((error) => {
        initialization = undefined;
        sessionId = undefined;
        throw error;
      });
    }
    await initialization;
  };

  states.get = (key) => {
    if (!directory) throw new Error('Canvas state store has not been initialized.');
    if (Map.prototype.has.call(states, key)) return Map.prototype.get.call(states, key);
    const filename = stateFilename(key);
    let content;
    try {
      content = readFileSync(join(directory, filename), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return undefined;
      throw new Error(`Cannot read persisted canvas state: ${filename}`, { cause: error });
    }
    let state;
    try {
      state = JSON.parse(content);
    } catch (error) {
      throw new Error(`Invalid persisted canvas state: ${filename}`, { cause: error });
    }
    const schema = {
      ...getActionInputSchema('set_state'),
      required: ['artifactId', 'title', 'theme', 'status', 'message', 'items', 'links', 'metadata'],
    };
    const validation = validateAgainstSchema(schema, state);
    if (!validation.valid || state.version !== CANVAS_VERSION || state.kind !== 'kbx.canvas.foundation'
        || typeof state.updatedAt !== 'string'
        || typeof state.artifactId !== 'string' || getStateKey(state.artifactId) !== state.artifactId
        || state.artifactId !== key
        || (state.revision !== undefined && (!Number.isSafeInteger(state.revision) || state.revision < 0))) {
      throw new Error(`Invalid persisted canvas state: ${filename}`);
    }
    state.revision ??= 0;
    Map.prototype.set.call(states, key, state);
    return state;
  };

  states.set = (key, state) => {
    if (!directory) {
      throw new Error('Canvas state store has not been initialized.');
    }
    if (key !== state.artifactId) {
      throw new Error('Canvas state identity does not match its store key.');
    }
    states.get(key);
    const target = join(directory, stateFilename(key));
    const temporary = join(directory, `.pending-${randomUUID()}`);
    const content = JSON.stringify(state);
    let created = false;
    try {
      writeFileSync(temporary, content, { flag: 'wx', mode: 0o600 });
      created = true;
      renameSync(temporary, target);
    } catch (error) {
      if (error.code === 'EEXIST' && !created) {
        throw error;
      }
      try {
        unlinkSync(temporary);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') {
          throw new AggregateError([error, cleanupError], 'Canvas state could not be saved or cleaned up.');
        }
      }
      throw error;
    }
    Map.prototype.set.call(states, key, state);
    return states;
  };

  return states;
}
