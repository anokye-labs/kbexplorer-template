import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { CANVAS_VERSION, getActionInputSchema, getStateKey, validateAgainstSchema } from './contracts.mjs';

function stateFilename(artifactId) {
  const digest = createHash('sha256').update(artifactId).digest('hex');
  return `${digest}.json`;
}

export function createPersistentStore() {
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
        const nextDirectory = join(workspacePath, 'files', 'kbx-canvas-foundation');
        mkdirSync(nextDirectory, { recursive: true });
        const loaded = new Map();
        for (const filename of readdirSync(nextDirectory)) {
          if (!filename.endsWith('.json')) continue;
          const state = JSON.parse(readFileSync(join(nextDirectory, filename), 'utf8'));
          const schema = {
            ...getActionInputSchema('set_state'),
            required: ['artifactId', 'title', 'theme', 'status', 'message', 'items', 'links', 'metadata'],
          };
          const validation = validateAgainstSchema(schema, state);
          if (!validation.valid || state.version !== CANVAS_VERSION || state.kind !== 'kbx.canvas.foundation'
              || typeof state.updatedAt !== 'string'
              || typeof state.artifactId !== 'string' || getStateKey(state.artifactId) !== state.artifactId
              || filename !== stateFilename(state.artifactId)) {
            throw new Error(`Invalid persisted canvas state: ${filename}`);
          }
          loaded.set(state.artifactId, state);
        }
        for (const [key, state] of loaded) {
          Map.prototype.set.call(states, key, state);
        }
        directory = nextDirectory;
      })().catch((error) => {
        initialization = undefined;
        sessionId = undefined;
        throw error;
      });
    }
    await initialization;
  };

  states.set = (key, state) => {
    if (!directory) {
      throw new Error('Canvas state store has not been initialized.');
    }
    if (key !== state.artifactId) {
      throw new Error('Canvas state identity does not match its store key.');
    }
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
