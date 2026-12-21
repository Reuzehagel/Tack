import { uploadId } from './uploads'

// Deletes uploads no saved text has used for two days. It runs once a day (the Cron Trigger in cloudflare.config.ts),
// so an image stays at least a day after its last text lets go of it, and a new one two days before it must be in a
// saved text: time to undo, to cut it from one text and paste it in another, or to finish a draft.
const UPLOAD_GRACE_MS = 2 * 24 * 60 * 60 * 1000

// The texts that hold `![name](/api/uploads/<id>)`: descriptions, comments and replies, and documents; and pictures. A new column that
// can hold one goes here, or its images are deleted; worker/schema.test.ts fails until every TEXT column is placed.
export const texts = `SELECT description AS text FROM issues WHERE description LIKE '%/api/uploads/%'
  UNION ALL SELECT body FROM issue_events WHERE body LIKE '%/api/uploads/%'
  UNION ALL SELECT content FROM documents WHERE content LIKE '%/api/uploads/%'
  UNION ALL SELECT avatar_url FROM users WHERE avatar_url LIKE '%/api/uploads/%'`

export const referencedUploads = (texts: string[]) =>
  new Set(texts.flatMap((text) => [...text.matchAll(new RegExp(`/api/uploads/(${uploadId})`, 'g'))].map((match) => match[1]!)))

// R2's delete takes up to 1000 keys at a time.
const chunks = <T>(items: T[], size = 1000) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))

export async function sweepUploads(env: Pick<Env, 'DB' | 'UPLOADS'>, now: number) {
  const { results } = await env.DB.prepare(texts).all<{ text: string }>()
  const seen = [...referencedUploads(results.map((row) => row.text))]
  const nowIso = new Date(now).toISOString()
  for (const ids of chunks(seen))
    await env.DB.prepare('UPDATE uploads SET last_seen = ? WHERE id IN (SELECT value FROM json_each(?))').bind(nowIso, JSON.stringify(ids)).run()
  const stale = (
    await env.DB.prepare('SELECT id FROM uploads WHERE last_seen < ?')
      .bind(new Date(now - UPLOAD_GRACE_MS).toISOString())
      .all<{ id: string }>()
  ).results.map((row) => row.id)
  // The file goes first: if that fails, the row stays and the next sweep tries again.
  for (const ids of chunks(stale)) {
    await env.UPLOADS.delete(ids)
    await env.DB.prepare('DELETE FROM uploads WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).run()
  }
  return stale
}
