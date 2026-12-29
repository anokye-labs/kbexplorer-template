import {
  createFoundationState,
  getActionInputSchema,
  getStateKey,
  normalizeInput,
  resolveActionRequest,
  validateVariantState,
} from './contracts.mjs';

export function createCanvasProvider({
  id = 'kbx-canvas-foundation',
  bridge,
  stateStore,
  displayName = 'KBX Canvas Foundation',
  description = 'Reusable canvas shell for KBX graphs and future DAG variants.',
  validateState,
}) {
  const instanceArtifacts = new Map();
  const provider = {
    id,
    displayName,
    description,
    inputSchema: {
      ...getActionInputSchema('set_state'),
      required: [],
    },
    actions: [
      {
        name: 'set_state',
        description: 'Merge supplied fields into the durable state; metadata keys are merged.',
        inputSchema: { ...getActionInputSchema('set_state'), required: [] },
      },
      {
        name: 'replace_state',
        description: 'Replace the durable state; omitted fields use defaults, including empty metadata.',
        inputSchema: { ...getActionInputSchema('replace_state'), required: [] },
      },
      {
        name: 'append_item',
        description: 'Append a generic task or element to the current canvas state.',
        inputSchema: getActionInputSchema('append_item'),
      },
      {
        name: 'set_theme',
        description: 'Update the active theme for the current canvas artifact.',
        inputSchema: getActionInputSchema('set_theme'),
      },
      {
        name: 'append_link',
        description: 'Append a generic external or internal link to the current canvas state.',
        inputSchema: getActionInputSchema('append_link'),
      },
    ],
    open: async (request = {}) => {
      if (typeof stateStore.initialize === 'function') {
        await stateStore.initialize(request.session);
      }
      const input = normalizeInput(request.input ?? {});
      const artifactId = getStateKey(request.artifactId ?? request.documentId ?? request.id ?? input.artifactId ?? 'kbx-canvas-artifact');
      const current = stateStore.get(artifactId);

      if (current) {
        assertValid(current);
        if (request.instanceId) {
          instanceArtifacts.set(request.instanceId, artifactId);
        }
        return {
          url: `http://127.0.0.1:${bridge.port}/canvas/${encodeURIComponent(artifactId)}?artifactId=${encodeURIComponent(artifactId)}&instanceId=${encodeURIComponent(request.instanceId || 'default')}&capability=${encodeURIComponent(bridge.capability)}`,
          title: current.title,
          status: current.status,
        };
      }

      const durable = createFoundationState({ ...input, artifactId });
      assertValid(durable);
      stateStore.set(artifactId, durable);
      if (request.instanceId) {
        instanceArtifacts.set(request.instanceId, artifactId);
      }

      return {
        url: `http://127.0.0.1:${bridge.port}/canvas/${encodeURIComponent(artifactId)}?artifactId=${encodeURIComponent(artifactId)}&instanceId=${encodeURIComponent(request.instanceId || 'default')}&capability=${encodeURIComponent(bridge.capability)}`,
        title: durable.title,
        status: durable.status,
      };
    },
    invoke: async (request = {}) => {
      const actionName = request.action || request.name;
      const payload = request.payload ?? {};
      const artifactId = getStateKey(payload.artifactId ?? request.artifactId ?? request.documentId ?? 'kbx-canvas-artifact');
      const result = resolveActionRequest({
        stateStore,
        artifactId,
        action: actionName,
        payload,
        defaultTitle: 'KBX Canvas',
        validateState,
      });

      if (!result.ok) {
        return {
          ok: false,
          error: result.errors.join('; '),
        };
      }

      if (typeof bridge?.publishState === 'function') {
        bridge.publishState(artifactId, result.state);
      }
      return {
        ok: true,
        state: result.state,
      };
    },
    close: async (request = {}) => {
      if (request.instanceId) {
        instanceArtifacts.delete(request.instanceId);
      }
      const artifactId = getStateKey(request.artifactId ?? request.documentId ?? 'kbx-canvas-artifact');
      return { ok: true, detached: true, artifactId };
    },
  };

  provider.actions = provider.actions.map((action) => ({
    ...action,
    handler: async ({ instanceId, input }) => {
      const artifactId = instanceArtifacts.get(instanceId);
      if (!artifactId) {
        return { ok: false, error: 'Canvas instance is not open' };
      }
      return provider.invoke({
        action: action.name,
        artifactId,
        payload: { ...input, artifactId },
      });
    },
  }));
  provider.onClose = provider.close;

  return provider;

  function assertValid(state) {
    const errors = validateVariantState(validateState, state);
    if (errors.length) throw new Error(`Invalid variant state: ${errors.join('; ')}`);
  }
}
