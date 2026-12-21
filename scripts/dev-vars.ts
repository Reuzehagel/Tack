// .dev.vars, the local settings the dev server reads when it starts (Local settings in docs/tooling.md).
// cloudflare.config.ts reads it its own way, since it can't import node:fs.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

const text = () => (existsSync('.dev.vars') ? readFileSync('.dev.vars', 'utf8') : '')

export const devVar = (name: string) =>
  text()
    .match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]
    ?.trim()

export function addDevVar(name: string, value: string) {
  const before = text()
  appendFileSync('.dev.vars', `${before && !before.endsWith('\n') ? '\n' : ''}${name}=${value}\n`)
}
