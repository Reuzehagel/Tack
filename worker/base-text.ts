import { refuseWhen } from './refuse'
import { baseHeader, textVersion } from './text-version'
import { error } from './routes/table'

// Checks the text a save says it started from (baseHeader) against the row `from` finds by id (like 'issues WHERE
// number'). `answer` is what to say instead of saving: a 409 with the stored text as `current`, for the editor to merge
// with. `guards` go first in the save's batch, so a change that lands after this check refuses it too. Without the
// header, as from agents, everything goes through; so does a save of the very text that's stored, like one sent again
// because its answer got lost. A row that's gone is the route's to report.
export async function checkBase(
  db: D1Database,
  request: Request,
  from: string,
  id: number,
  texts: Record<string, string | undefined>,
): Promise<{ answer?: Response; guards: D1PreparedStatement[] }> {
  const header = request.headers.get(baseHeader)
  if (header === null) return { guards: [] }
  const [field = '', version] = header.split(' ')
  // The field's name goes into the SQL, so only the route's own.
  const next = Object.hasOwn(texts, field) ? texts[field] : undefined
  if (next === undefined || !version) return { answer: error(400, `${baseHeader} must name a text the request changes, and its version`), guards: [] }
  const row = await db.prepare(`SELECT ${field} AS text FROM ${from} = ?`).bind(id).first<{ text: string }>()
  if (!row) return { guards: [] }
  if (textVersion(row.text) !== version && row.text.trim() !== next.trim()) {
    return { answer: Response.json({ error: `The ${field} changed since this save started`, current: row.text }, { status: 409 }), guards: [] }
  }
  return { guards: [refuseWhen(db, `(SELECT ${field} FROM ${from} = ?) IS NOT ?`, id, row.text)] }
}
