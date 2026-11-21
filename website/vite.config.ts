import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  base: '/',
  resolve: { preserveSymlinks: true },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        dockPreview: resolve(__dirname, 'dock-preview.html'),
        companionPreview: resolve(__dirname, 'companion-preview.html'),
      },
    },
  },
});
