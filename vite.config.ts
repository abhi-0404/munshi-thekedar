import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The web app lives in src/web. It builds to dist/, which server/index.ts serves.
// BASE lets the same build run from a sub-path (for example GitHub Pages).
export default defineConfig({
  root: 'src/web',
  base: process.env.BASE ?? '/',
  plugins: [react()],
  build: { outDir: '../../dist', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:8080' } },
});
