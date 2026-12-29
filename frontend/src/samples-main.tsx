import '@fontsource/hind/400.css'
import '@fontsource/hind/500.css'
import '@fontsource/hind/600.css'
import '@fontsource/tiro-devanagari-hindi/400.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Samples } from './Samples'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element in samples.html')

createRoot(root).render(
  <StrictMode>
    <Samples />
  </StrictMode>,
)
