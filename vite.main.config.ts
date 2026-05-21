import { defineConfig } from 'vite';

// https://vitejs.dev/config
export default defineConfig({
  build: {
    rollupOptions: {
      external: [
        'electron',
        'electron-squirrel-startup',
        'node:path',
        'node:fs',
        'path',
        'fs',
      ],
    },
  },
});

