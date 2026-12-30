import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/client',
  publicDir: '../../public',
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    target: 'chrome95',
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL('./src/client/index.html', import.meta.url)),
        overlay: fileURLToPath(new URL('./src/client/overlay.html', import.meta.url)),
      },
    },
  },
});
