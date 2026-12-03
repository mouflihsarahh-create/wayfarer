import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { openSharedLink } from './state'
import './styles.css'

// A share link pasted into a tab where Wayfarer is already open only changes the #: reload to read it.
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#z=')) location.reload() })

// Unpack a shared trip (if the link carries one) before the app reads this browser's trip.
openSharedLink().finally(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
)
