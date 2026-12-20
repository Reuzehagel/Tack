// pnpm db:sql "SELECT …" [--remote]: runs SQL on Tack's local D1 database (or Cloudflare's, or a self-hosted server's) and prints what it
// returns, its columns then a row per line, as JSON. Run one statement per call: given several, the local database
// answers with the last one's rows only.
import { querySql } from './d1.ts'

const sql = process.argv.slice(2).find((arg) => !arg.startsWith('--'))
if (!sql) {
  console.error('Usage: pnpm db:sql "<SQL>" [--remote | --self-hosted]')
  process.exit(1)
}
try {
  for (const { columns, rows } of querySql(sql, { remote: process.argv.includes('--remote') })) {
    if (columns.length === 0) continue
    console.log(JSON.stringify(columns))
    for (const row of rows) console.log(JSON.stringify(row))
  }
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}
