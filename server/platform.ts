// Self-hosting: the Worker's Cloudflare bindings rebuilt on Node, so server/node.ts can hand the same Worker an Env.
// Only what worker/*.ts calls is here; a binding method the Worker starts using needs adding too.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { createTransport } from 'nodemailer'

// D1 on a node:sqlite database: the same SQLite, so the same SQL and migrations. node:sqlite is synchronous, so a
// batch runs whole before anything else does, as D1's does.
export function d1(db: DatabaseSync) {
  const statement = (sql: string, values: SQLInputValue[]) => {
    const execute = () => {
      const stmt = db.prepare(sql)
      if (stmt.columns().length === 0) {
        const { changes, lastInsertRowid } = stmt.run(...values)
        return { results: [], success: true, meta: { changes: Number(changes), last_row_id: Number(lastInsertRowid) } }
      }
      return { results: stmt.all(...values), success: true, meta: { changes: 0, last_row_id: 0 } }
    }
    return {
      // D1 stores a boolean as 1 or 0; node:sqlite refuses one.
      bind: (...bound: unknown[]) => statement(sql, bound.map((value) => (typeof value === 'boolean' ? Number(value) : value)) as SQLInputValue[]),
      first: async () => db.prepare(sql).get(...values) ?? null,
      all: async () => execute(),
      run: async () => execute(),
      execute,
    }
  }
  return {
    prepare: (sql: string) => statement(sql, []),
    batch: async (statements: ReturnType<typeof statement>[]) => transaction(db, () => statements.map((stmt) => stmt.execute())),
  }
}

function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (cause) {
    db.exec('ROLLBACK')
    throw cause
  }
}

// `migrations/` applied as `cf d1 migrations apply` does: each file once, in order, in its own transaction, recorded in
// D1's own d1_migrations table. Answers the names it applied.
export function migrate(db: DatabaseSync, folder: string) {
  db.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
  const applied = new Set(
    db
      .prepare('SELECT name FROM d1_migrations')
      .all()
      .map((row) => row.name),
  )
  const pending = readdirSync(folder)
    .filter((name) => name.endsWith('.sql') && !applied.has(name))
    .sort()
  for (const name of pending) {
    transaction(db, () => {
      db.exec(readFileSync(join(folder, name), 'utf8'))
      db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(name)
    })
  }
  return pending
}

type StoredMetadata = { contentType?: string }

// R2 as a folder: each upload is a file named by its id (the Worker makes it a UUID), with its content type beside it.
export function bucket(folder: string) {
  mkdirSync(folder, { recursive: true })
  const path = (key: string) => join(folder, key)
  return {
    async put(key: string, bytes: Uint8Array, options?: { httpMetadata?: StoredMetadata }) {
      writeFileSync(`${path(key)}.json`, JSON.stringify({ contentType: options?.httpMetadata?.contentType }))
      writeFileSync(path(key), bytes)
    },
    async get(key: string) {
      if (!existsSync(path(key))) return null
      const { contentType } = JSON.parse(readFileSync(`${path(key)}.json`, 'utf8')) as StoredMetadata
      return {
        body: readFileSync(path(key)),
        // An id never changes what it holds, so it is its own etag.
        httpEtag: `"${key}"`,
        writeHttpMetadata: (headers: Headers) => contentType && headers.set('content-type', contentType),
      }
    },
    // head and list are R2's too; the API tests (worker/api-harness.ts) read the bucket with them.
    async head(key: string) {
      return existsSync(path(key)) ? { key } : null
    },
    async list() {
      return { objects: readdirSync(folder).flatMap((name) => (name.endsWith('.json') ? [] : [{ key: name }])) }
    },
    async delete(keys: string | string[]) {
      for (const key of [keys].flat()) {
        rmSync(path(key), { force: true })
        rmSync(`${path(key)}.json`, { force: true })
      }
    },
  }
}

// The Rate Limiting binding as a fixed window per key, in this process's memory.
export function limiter({ limit, period }: { limit: number; period: number }) {
  const windows = new Map<string, { count: number; ends: number }>()
  return {
    async limit({ key }: { key: string }, now = Date.now()) {
      let window = windows.get(key)
      if (!window || window.ends <= now) {
        for (const [old, { ends }] of windows) if (ends <= now) windows.delete(old)
        window = { count: 0, ends: now + period * 1000 }
        windows.set(key, window)
      }
      return { success: ++window.count <= limit }
    },
  }
}

// Cloudflare's send_email binding over SMTP. SMTP_URL is a nodemailer connection URL, like
// smtps://user:password@smtp.example.com (port 465) or smtp://user:password@smtp.example.com:587 (STARTTLS).
export function smtp(url: string) {
  const transport = createTransport(url)
  return {
    async send({ from, ...message }: { from: { email: string; name: string }; to: string; subject: string; text: string }) {
      const { messageId } = await transport.sendMail({ from: { address: from.email, name: from.name }, ...message })
      return { messageId }
    },
  }
}
