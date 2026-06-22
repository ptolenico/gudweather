import { defineConfig } from 'vite';

// Relative base so the built app works from any sub-path (GitHub Pages, etc.)
export default defineConfig({
  base: './',
  build: {
    // Stable, un-hashed filenames so manual FTP re-uploads always line up with
    // index.html. (Default hashed names break overwrites for simple hosting.)
    rollupOptions: {
      output: {
        entryFileNames: 'assets/app.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/app.[ext]',
      },
    },
  },
  server: {
    host: true,
    port: 5173,
  },
});
