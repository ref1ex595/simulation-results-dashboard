import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
// Inter Variable with its optical-size axis, served from our own build (no request to a font CDN).
import '@fontsource-variable/inter/opsz.css'
import App from './App.jsx'
import './styles.css'

// Show the focus ring only for keyboard users: Tab/arrows turn it on, a pointer turns it off.
document.addEventListener('keydown', (e) => {
  if (['Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) document.documentElement.classList.add('kbd')
})
document.addEventListener('pointerdown', () => document.documentElement.classList.remove('kbd'))

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
