import { fileURLToPath } from 'node:url';
import { createCanvasFoundation } from '../../../.github/extensions/kbx-canvas-foundation/index.mjs';

export function createSampleVariant() {
  return createCanvasFoundation({
    id: 'sample-relationships',
    displayName: 'Sample relationships',
    description: 'Independent relationship canvas.',
    rendererPath: fileURLToPath(new URL('./renderer.mjs', import.meta.url)),
    validateState(state) {
      const graph = state.metadata.sample;
      if (!graph || graph.version !== 1 || !Array.isArray(graph.edges)
          || graph.edges.some(edge => !edge || typeof edge.from !== 'string' || typeof edge.to !== 'string')) {
        return ['metadata.sample must contain version 1 edges with string endpoints'];
      }
      return [];
    },
  });
}
