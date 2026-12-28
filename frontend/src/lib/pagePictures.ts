import { loadReader } from './pdf'
import { PDF_FILES } from './pdfFiles'

/** In dots. Enough for small print, and quick to send from a phone. */
const LONGEST_SIDE = 2200
/** The same limit as on the server. */
const MOST_BYTES = 3 * 1024 * 1024
/** Nearly every page fits at the first one. */
const QUALITIES = [0.8, 0.5, 0.2]

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((done) => {
    canvas.toBlob(done, 'image/jpeg', quality)
  })

/** Opens a PDF here in the browser, to make a picture of single pages. */
export async function openPictures(file: File) {
  const reader = await loadReader()
  const opening = reader.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    verbosity: 0,
    wasmUrl: new URL(PDF_FILES, window.location.origin).href,
    useWasm: false,
  })
  const pdf = await opening.promise

  return {
    /** A new JPEG, which holds nothing from the file but how the page looks. */
    async draw(number: number) {
      const page = await pdf.getPage(number)
      const { width, height } = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: LONGEST_SIDE / Math.max(width, height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      try {
        await page.render({ canvas, viewport }).promise
        for (const quality of QUALITIES) {
          // Another try is needed only when the one before was too big.
          // oxlint-disable-next-line no-await-in-loop
          const picture = await toJpeg(canvas, quality)
          if (picture && picture.size <= MOST_BYTES) return picture
        }
        throw new Error('the picture is too big')
      } finally {
        page.cleanup()
        // Some phones keep the memory of a canvas until it is empty.
        canvas.width = 0
        canvas.height = 0
      }
    },
    close: () => void opening.destroy(),
  }
}
