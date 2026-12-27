/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set by sample-api.ts, so the sample notice disappears together with the sample replies. */
  readonly VITE_SAMPLE_DATA?: boolean
  /** Set by `npm run dev:practice`. */
  readonly VITE_PRACTICE?: boolean
}
