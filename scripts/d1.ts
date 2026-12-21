// Runs one parameterized statement on Tack's D1 database through the cf CLI: the local copy, or Cloudflare's with remote.
// Given --self-hosted, on the self-hosted server's SQLite file instead ($DATA_DIR/tack.db, see docs/self-hosting.md).
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { remoteDatabaseId } from './cloudflare.ts'

// The local copy's key, as in cloudflare.config.ts; Cloudflare's database is found by name (scripts/cloudflare.ts).
const LOCAL_DB = '16321210-59cf-438e-8e48-14ad343ca3ef'
const cf = join(dirname(createRequire(import.meta.url).resolve('cf/package.json')), 'bin', 'cf')

type Result = { success: boolean; meta: { changes: number }; results: { columns: string[]; rows: unknown[][] } }

export const selfHosted = process.argv.includes('--self-hosted')

function selfHostedRaw(sql: string, params: string[]): Result[] {
  const file = join(resolve(process.env.DATA_DIR ?? join(import.meta.dirname, '../data')), 'tack.db')
  if (!existsSync(file)) throw new Error(`No database at ${file}: start the server once (pnpm start) to create it, or set DATA_DIR.`)
  const stmt = new DatabaseSync(file, { timeout: 5000 }).prepare(sql)
  const columns = stmt.columns().map((column) => column.name)
  if (columns.length === 0) return [{ success: true, meta: { changes: Number(stmt.run(...params).changes) }, results: { columns, rows: [] } }]
  stmt.setReturnArrays(true)
  return [{ success: true, meta: { changes: 0 }, results: { columns, rows: stmt.all(...params) as unknown as unknown[][] } }]
}

// Every statement's result, in order.
function raw(sql: string, params: string[], remote: boolean) {
  if (selfHosted) return selfHostedRaw(sql, params)
  // As one JSON body, so a value or SQL that starts with "-" (a PEM key, a negative number, a comment) isn't read as a flag.
  const database = remote ? remoteDatabaseId() : LOCAL_DB
  if (!database) throw new Error('No database on Cloudflare yet: pnpm run deploy creates it.')
  const args = [cf, 'd1', 'raw', database, '--body', JSON.stringify({ sql, params }), ...(remote ? [] : ['--local'])]
  // No shell, so values reach cf as they are, quotes and spaces included.
  const { status, stdout: output, stderr, error } = spawnSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (error) throw error
  // cf boxes the API's error: "┌ APIError", "│ [10001] no such table: x: SQLITE_ERROR", "│ 500 Internal Server Error", "└".
  if (status !== 0) throw new Error(stderr.match(/^│ (\[\d+\] .*)$/mu)?.[1] ?? (stderr.trim() || `cf exited with ${status}`))
  process.stderr.write(stderr)
  const results = JSON.parse(output.slice(output.indexOf('['))) as Result[]
  if (!results.every((result) => result.success)) throw new Error(`The query failed:\n${output}`)
  return results
}

export const runSql = (sql: string, params: string[], { remote = false } = {}) => raw(sql, params, remote)[0]!.meta.changes

// What each statement returns, as columns and rows.
export const querySql = (sql: string, { remote = false } = {}) => raw(sql, [], remote).map((result) => result.results)
