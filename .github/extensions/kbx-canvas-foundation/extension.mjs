import { createCanvas, joinSession } from '@microsoft/copilot-sdk/extension';
import { createBridge } from './src/http-server.mjs';
import { createCanvasProvider } from './src/provider.mjs';

const bridge = await createBridge({
  stateStore: new Map(),
  providerId: 'kbx-canvas-foundation',
});

try {
  await joinSession({
    canvases: {
      definitions: [
        createCanvas(createCanvasProvider({
          id: 'kbx-canvas-foundation',
          bridge,
          stateStore: bridge.stateStore,
        })),
      ],
    },
  });
} catch (error) {
  await bridge.close();
  throw error;
}
