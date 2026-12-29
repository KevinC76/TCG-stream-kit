import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The server only answers pages of its own address, so the address of the page has to stay visible to it.
const api = { target: 'http://localhost:3000', changeOrigin: false };
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, target: ['chrome103', 'safari15'] },
  server: { host: true, proxy: { '/api': api, '/img': api, '/ws': { ...api, ws: true } } },
});
