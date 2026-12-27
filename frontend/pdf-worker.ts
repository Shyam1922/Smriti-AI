import type { Plugin } from 'vite'

const BEFORE =
  /const mcid = args\[1\] instanceof Dict \? args\[1\]\.get\("MCID"\) : null;\s*textContent\.items\.push\(\{\s*type: "beginMarkedContentProps",/g

const AFTER = `const props = args[1] instanceof Name ? resources?.get("Properties")?.get(args[1].name) : args[1];
              const mcid = props instanceof Dict ? props.get("MCID") : null;
              const actualText = props instanceof Dict ? props.get("ActualText") : null;
              textContent.items.push({
                actualText: typeof actualText === "string" ? stringToPDFString(actualText) : null,
                type: "beginMarkedContentProps",`

/** A PDF can hold the real letters of a joined shape as "ActualText". Most Hindi files from a
 *  browser or Google Docs do, but pdf.js leaves it out. This adds it to what pdf.js returns.
 *  The version of pdf.js is fixed in package.json. If another one looks different, this stops the build. */
export function addActualText(code: string) {
  if (code.match(BEFORE)?.length !== 1) throw new Error('pdf.js has changed, so check frontend/pdf-worker.ts.')
  return code.replace(BEFORE, AFTER)
}

export const pdfWorker = (): Plugin => ({
  name: 'smriti-pdf-worker',
  transform: (code, id) => {
    const [file, query = ''] = id.split('?')
    // Vite also makes a small module that holds only the address of the worker.
    const isAddress = query.split('&').includes('worker')
    if (!file?.endsWith('/pdfjs-dist/legacy/build/pdf.worker.mjs') || isAddress) return null
    return { code: addActualText(code), map: null }
  },
})
