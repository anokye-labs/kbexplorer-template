import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const viteEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const apiBase = process.env.VITE_GH_API_BASE ?? viteEnv.VITE_GH_API_BASE;
  const engineEnv = mode === 'test'
    ? { VITE_GH_API_BASE: 'http://127.0.0.1:3456' }
    : apiBase
      ? { VITE_GH_API_BASE: apiBase }
      : {};

  return {
    define: {
      __KBX_ENGINE_ENV__: JSON.stringify(engineEnv),
    },
    plugins: [react()],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
    },
  };
});
