// Runs one parameterized statement on Tack's D1 database through the cf CLI: the local copy, or Cloudflare's with remote.
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const DATABASE_ID = '16321210-59cf-438e-8e48-14ad343ca3ef'
const cf = join(dirname(createRequire(import.meta.url).resolve('cf/package.json')), 'bin', 'cf')

export function runSql(sql: string, params: string[], { remote = false } = {}) {
  const args = [cf, 'd1', 'raw', DATABASE_ID, '--sql', sql, ...(remote ? [] : ['--local'])]
  if (params.length > 0) args.push('--params', ...params)
  // No shell, so values reach cf as they are, quotes and spaces included.
  const output = execFileSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  const [result] = JSON.parse(output) as { success: boolean; meta: { changes: number } }[]
  if (!result?.success) throw new Error(`The query failed:\n${output}`)
  return result.meta.changes
}
