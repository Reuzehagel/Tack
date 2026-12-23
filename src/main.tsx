import { RouterProvider, createRouter } from '@tanstack/react-router'
import { type ErrorInfo, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import DesignSystemProvider from './design-system/provider'
import { reloadStalePages } from './data/session'
import { routeTree } from './routeTree.gen'
import './index.css'

// Pointing at a link loads its page's code, and any route loader, before the click.
const router = createRouter({ routeTree, defaultPreload: 'intent' })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

declare global {
  interface Window {
    // In index.html, so it's there when this file isn't.
    loadAgain(): void
  }
}

// A page's code that a deploy replaced, as each browser words it. The router reloads once for one; right after a deploy
// it can take more.
const missingCode = /dynamically imported module|Importing a module script failed|Unable to preload CSS/

function onError(error: unknown, { componentStack }: ErrorInfo) {
  if (error instanceof Error && missingCode.test(error.message)) return window.loadAgain()
  console.error(error, componentStack)
}

reloadStalePages()

createRoot(document.getElementById('root')!, { onCaughtError: onError, onUncaughtError: onError }).render(
  <StrictMode>
    <DesignSystemProvider>
      <RouterProvider router={router} />
    </DesignSystemProvider>
  </StrictMode>,
)
