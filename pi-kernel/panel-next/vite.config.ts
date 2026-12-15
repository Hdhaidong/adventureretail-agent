import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      '/api': 'http://127.0.0.1:8901',
      '/events': 'http://127.0.0.1:8901',
    },
  },
  build: {
    // 固定产物文件名(去哈希):durable console 面板白名单按精确路径托管
    rollupOptions: {
      output: {
        entryFileNames: 'assets/index.js',
        assetFileNames: 'assets/index.[ext]',
      },
    },
  },
})
