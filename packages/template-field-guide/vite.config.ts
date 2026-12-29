import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  define: mode === 'test' ? {
    'import.meta.env.VITE_GH_API_BASE': JSON.stringify('http://127.0.0.1:3456'),
    'import.meta.env.VITE_KB_OWNER': JSON.stringify('anokye-labs'),
    'import.meta.env.VITE_KB_REPO': JSON.stringify('kbexplorer-template'),
    'import.meta.env.VITE_KB_PATH': JSON.stringify(''),
    'import.meta.env.VITE_KB_BRANCH': JSON.stringify('main'),
  } : {},
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    ...(mode === 'test' ? { rolldownOptions: { input: ['index.html', 'test/fixture.html'] } } : {}),
  },
}));
