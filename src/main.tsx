import { RouterProvider, createRouter } from '@tanstack/react-router'
import { StrictMode } from 'react'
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

reloadStalePages()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DesignSystemProvider>
      <RouterProvider router={router} />
    </DesignSystemProvider>
  </StrictMode>,
)
