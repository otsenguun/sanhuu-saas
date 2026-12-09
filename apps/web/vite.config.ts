import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      // shared-ийг build хийлгүйгээр эх кодоос нь шууд ашиглана
      '@sanhuu/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    rolldownOptions: {
      output: {
        // Вендор санг тусдаа, урт хугацаанд cache-лэгдэх chunk болгоно (хуудсууд router-т lazy)
        codeSplitting: {
          groups: [
            { name: 'xlsx', test: /[\\/]node_modules[\\/]xlsx[\\/]/, priority: 40 },
            { name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'router', test: /[\\/]node_modules[\\/](react-router|cookie|set-cookie-parser)[\\/]/, priority: 20 },
            { name: 'validation', test: /[\\/]node_modules[\\/](zod|@hookform|react-hook-form|decimal\.js)[\\/]/, priority: 15 },
            { name: 'vendor', test: /[\\/]node_modules[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.API_URL ?? 'http://localhost:3000', changeOrigin: true } },
  },
});
