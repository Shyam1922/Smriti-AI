import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { pdfFiles } from './pdf-files.ts'
import { pdfWorker } from './pdf-worker.ts'
import { sampleApi } from './sample-api.ts'

// `npm run dev` uses sample data. The other two use the server on port 8000, and
// `npm run dev:practice` also says on every screen that it is the practice server.
export default defineConfig(({ mode }) => {
  const isPractice = mode === 'practice'
  const usesBackend = isPractice || mode === 'backend'
  return {
    plugins: [react(), tailwindcss(), pdfWorker(), pdfFiles(), !usesBackend && sampleApi()],
    worker: { format: 'es', plugins: () => [pdfWorker()] },
    define: isPractice ? { 'import.meta.env.VITE_PRACTICE': 'true' } : {},
    server: {
      port: 5173,
      strictPort: true,
      proxy: usesBackend ? { '/api/v1': 'http://127.0.0.1:8000' } : undefined,
    },
    test: {
      // Some tests walk through many screens, which takes longer on a busy computer.
      testTimeout: 15_000,
      environment: 'happy-dom',
      setupFiles: ['./src/test-setup.ts'],
    },
  }
})
