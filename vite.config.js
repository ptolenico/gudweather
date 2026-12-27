import { defineConfig } from 'vite';

// The filenames below never change, so browsers would happily keep running an old
// cached copy after an upload. Stamping the links with the build time makes each
// new index.html ask for the matching new files.
function stampAssets() {
  return {
    name: 'stamp-assets',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace(/(assets\/app\.(?:js|css))"/g, `$1?v=${Date.now()}"`),
    },
  };
}

// Relative base so the built app works from any sub-path (GitHub Pages, etc.)
export default defineConfig({
  base: './',
  plugins: [stampAssets()],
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
