import { defineConfig } from 'vite';

// Relative base so the built app works from any sub-path (GitHub Pages, etc.)
export default defineConfig({
  base: './',
  server: {
    host: true,
    port: 5173,
  },
});
