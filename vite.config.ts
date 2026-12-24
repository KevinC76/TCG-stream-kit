import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = 'http://localhost:3000';
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, target: ['chrome103', 'safari15'] },
  server: { host: true, proxy: { '/api': api, '/img': api, '/ws': { target: api, ws: true } } },
});
