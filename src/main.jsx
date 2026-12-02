import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Offline / repeat-visit cache (see public/sw.js). Registered after the page has finished
// loading so it never competes with the photos for bandwidth.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL
    navigator.serviceWorker
      .register(`${base}sw.js`)
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        // Save everything this visit already downloaded so the next visit is instant
        const urls = performance
          .getEntriesByType('resource')
          .map((e) => e.name)
          .filter((u) => u.startsWith(location.origin + base + 'assets/'))
        // ...and the page itself (on a first visit the worker was not in control yet when it loaded)
        if (reg.active) reg.active.postMessage({ type: 'cache-urls', urls, page: location.href })
      })
      .catch(() => {})
  })
}
