import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { sampleApi } from './sample-api.ts'

// `npm run dev` uses sample data. `npm run dev:backend` uses the server on port 8000.
export default defineConfig(({ mode }) => {
  const usesBackend = mode === 'backend'
  return {
    plugins: [react(), tailwindcss(), !usesBackend && sampleApi()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: usesBackend ? { '/api/v1': 'http://127.0.0.1:8000' } : undefined,
    },
    test: {
      environment: 'happy-dom',
      setupFiles: ['./src/test-setup.ts'],
    },
  }
})
