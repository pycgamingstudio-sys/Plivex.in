import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import AppErrorBoundary from '@/components/AppErrorBoundary'
import '@/index.css'

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/workspace-sw.js").catch(() => {
      // The workspace stays available when the browser disables offline support.
    });
  }, { once: true });
}

const rootElement = document.getElementById('root')

if (rootElement) {
  try { window.sessionStorage.removeItem('plivex:boot-retry') } catch { /* Storage is optional. */ }
  ReactDOM.createRoot(rootElement).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  )
} else {
  console.error('[Plivex] Root element #root was not found.')
}
