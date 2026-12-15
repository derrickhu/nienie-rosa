import { defineConfig } from 'vite';
import path from 'path';

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'wechat-minigame',
    emptyOutDir: false,
    target: 'es2020',
    assetsInlineLimit: 0,
    minify: 'esbuild',
    lib: {
      entry: path.resolve(__dirname, 'src/main.wechat.ts'),
      formats: ['iife'],
      name: 'NienieRosaWx',
      fileName: () => 'game-bundle.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
