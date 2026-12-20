import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// scripts/routes.ts regenerates the route tree with these too, for pnpm typecheck.
export const routerOptions = { target: 'react', autoCodeSplitting: true } as const

export default defineConfig({
  // The router plugin has to run before react().
  plugins: [tanstackRouter(routerOptions), react(), tailwindcss(), cloudflare()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
})
