// Runs one parameterized statement on one of Tack's databases: the local D1 copy or Cloudflare's, through the cf CLI, or
// a self-hosted server's SQLite file ($DATA_DIR/tack.db, see docs/self-hosting.md).
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { cfBin, remoteDatabaseId } from './cloudflare.ts'
import { LOCAL_DB } from './local-db.ts'

export type Target = 'local' | 'remote' | 'self-hosted'
export const targetNames: Record<Target, string> = { local: 'local', remote: 'Cloudflare', 'self-hosted': 'self-hosted' }

export const targetFlag = (): Target =>
  process.argv.includes('--self-hosted') ? 'self-hosted' : process.argv.includes('--remote') ? 'remote' : 'local'

type Result = { success: boolean; meta: { changes: number }; results: { columns: string[]; rows: unknown[][] } }

function selfHostedRaw(sql: string, params: string[]): Result[] {
  const file = join(resolve(process.env.DATA_DIR ?? join(import.meta.dirname, '../data')), 'tack.db')
  if (!existsSync(file)) throw new Error(`No database at ${file}: start the server once (pnpm start) to create it, or set DATA_DIR.`)
  const stmt = new DatabaseSync(file, { timeout: 5000 }).prepare(sql)
  const columns = stmt.columns().map((column) => column.name)
  if (columns.length === 0) return [{ success: true, meta: { changes: Number(stmt.run(...params).changes) }, results: { columns, rows: [] } }]
  stmt.setReturnArrays(true)
  return [{ success: true, meta: { changes: 0 }, results: { columns, rows: stmt.all(...params) as unknown as unknown[][] } }]
}

function raw(sql: string, params: string[], target: Target) {
  if (target === 'self-hosted') return selfHostedRaw(sql, params)
  // As one JSON body, so a value or SQL that starts with "-" (a PEM key, a negative number, a comment) isn't read as a flag.
  const database = target === 'remote' ? remoteDatabaseId() : LOCAL_DB
  if (!database) throw new Error('No database on Cloudflare yet: pnpm run deploy creates it.')
  const args = [cfBin, 'd1', 'raw', database, '--body', JSON.stringify({ sql, params }), ...(target === 'local' ? ['--local'] : [])]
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

export const runSql = (sql: string, params: string[], target: Target = 'local') => raw(sql, params, target)[0]!.meta.changes

export const querySql = (sql: string, params: string[], target: Target = 'local') => raw(sql, params, target).map((result) => result.results)
