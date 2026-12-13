import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: './',
  server: {
    port: 5173,
    strictPort: false
  },
  // 單檔離線版（npm run build:standalone）要把動態載入的調校面板一起包進主程式，否則離線版開調校面板會找不到檔案
  build: mode === 'standalone' ? { rollupOptions: { output: { inlineDynamicImports: true } } } : {}
}));
