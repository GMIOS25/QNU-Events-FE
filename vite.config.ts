import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    host: process.env.VITE_DEV_HOST || '127.0.0.1',
    ...(process.env.VITE_DEV_ALLOWED_HOSTS
      ? {
          allowedHosts: process.env.VITE_DEV_ALLOWED_HOSTS
            .split(',')
            .map((h) => h.trim())
            .filter(Boolean),
        }
      : {}),
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
})
