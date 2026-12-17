import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: { entry: 'src/index.ts', formats: ['es'], fileName: () => 'casa-cards.js' },
    outDir: 'dist',
    target: 'es2021',
    minify: 'esbuild',
    sourcemap: false,
  },
});
