import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { afterEach, vi } from 'vitest'
import { addActualText } from '../pdf-worker.ts'

// A browser gets this file from our own address. The tests read it from the disk.
vi.mock('pdfjs-dist/legacy/build/pdf.worker.mjs?worker&url', () => {
  const code = addActualText(readFileSync('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', 'utf-8'))
  return { default: `data:text/javascript;base64,${Buffer.from(code).toString('base64')}` }
})

afterEach(() => {
  cleanup()
  sessionStorage.clear()
})
