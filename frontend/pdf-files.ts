import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import { PDF_FILES } from './src/lib/pdfFiles.ts'

const FOLDER = new URL('node_modules/pdfjs-dist/', import.meta.url)
/** They open the kinds of pictures that most scanners make and browsers don't know. pdf.js also has
 *  faster ones in WebAssembly, but our pages don't allow that (see backend/app/api/pages.py). */
const FILES = ['jbig2_nowasm_fallback.js', 'openjpeg_nowasm_fallback.js']

const read = (name: string) => readFileSync(new URL(`wasm/${name}`, FOLDER))

/** pdf.js asks for these files by name when it needs them, so Vite can't find them by itself. */
export const pdfFiles = (): Plugin => ({
  name: 'smriti-pdf-files',
  buildStart() {
    const { version } = JSON.parse(readFileSync(new URL('package.json', FOLDER), 'utf-8')) as { version: string }
    if (!PDF_FILES.includes(`-${version}/`)) throw new Error('pdf.js has changed, so change frontend/src/lib/pdfFiles.ts.')
  },
  generateBundle() {
    for (const name of FILES) this.emitFile({ type: 'asset', fileName: `${PDF_FILES.slice(1)}${name}`, source: read(name) })
  },
  configureServer({ middlewares }) {
    middlewares.use(PDF_FILES, (request, response, next) => {
      const name = FILES.find((file) => request.url?.split('?')[0] === `/${file}`)
      if (!name) return next()
      response.setHeader('Content-Type', 'text/javascript')
      response.end(read(name))
    })
  },
})
