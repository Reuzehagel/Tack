// Regenerates src/routeTree.gen.ts from src/routes/ as the dev server's router plugin does, so a new page typechecks without it.
import { Generator, getConfig } from '@tanstack/router-generator'
import { fileURLToPath } from 'node:url'
import { routerOptions } from '../vite.config.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
await new Generator({ config: getConfig(routerOptions, root), root }).run()
