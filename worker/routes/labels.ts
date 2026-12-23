// Labels: creating, renaming, recoloring and deleting them. Which issues carry them is the issue PATCH (issues.ts).
import { labelColors, parseLabelPatch, parseNewLabel } from '../issue-input'
import { refuseWhen, retryRefused } from '../refuse'
import { fold } from '../text'
import { type Context, type Route, error, readJson } from './table'

// Every label's name, and the statement that refuses a batch once they are no longer these: another request's label
// can't slip in between the check of a name and its write.
const names = '(SELECT json_group_array(name) FROM (SELECT name FROM labels ORDER BY name))'
export async function labelNames(db: D1Database) {
  const { json } = (await db.prepare(`SELECT ${names} AS json`).first<{ json: string }>())!
  return { all: JSON.parse(json) as string[], unchanged: refuseWhen(db, `${names} IS NOT ?`, json) }
}

// A URL's path drops these segments, however they're encoded, so no request could name the label again.
export const isPathDots = (name: string) => name === '.' || name === '..'
const dotsProblem = "A label can't be called . or .."

async function changeLabel({ request, db, params }: Context) {
  let name = ''
  try {
    name = decodeURIComponent(params[0]!)
  } catch {}
  const label = await db.prepare('SELECT name, color FROM labels WHERE name = ?').bind(name).first<{ name: string; color: string }>()
  if (!label) return error(404, 'Label not found')
  if (request.method === 'DELETE') {
    // D1 enforces foreign keys, so issue_labels' ON DELETE CASCADE takes the label off its issues.
    await db.prepare('DELETE FROM labels WHERE name = ?').bind(name).run()
    return new Response(null, { status: 204 })
  }
  const parsed = parseLabelPatch(await readJson(request))
  if (!parsed.ok) return error(400, parsed.error)
  const { name: to = name, color = label.color } = parsed.value
  if (to === name) {
    await db.prepare('UPDATE labels SET color = ? WHERE name = ?').bind(color, name).run()
    return Response.json({ name, color })
  }
  if (isPathDots(to)) return error(400, dotsProblem)
  // labels.name is the key issue_labels points at, with no ON UPDATE, so a rename adds the new label, moves the links
  // and drops the old one, in one batch. The activity's past label events keep the old name.
  return retryRefused(async () => {
    const { all, unchanged } = await labelNames(db)
    if (!all.includes(name)) return error(404, 'Label not found')
    if (all.some((other) => other !== name && fold(other) === fold(to))) return error(409, `There's already a label called ${to}`)
    await db.batch([
      unchanged,
      db.prepare('INSERT INTO labels (name, color) VALUES (?, ?)').bind(to, color),
      db.prepare('UPDATE issue_labels SET label_name = ? WHERE label_name = ?').bind(to, name),
      db.prepare('DELETE FROM labels WHERE name = ?').bind(name),
    ])
    return Response.json({ name: to, color })
  })
}

const labelPath = /^\/api\/labels\/([^/]+)$/

export const labelRoutes: Route[] = [
  [
    'POST',
    '/api/labels',
    async ({ request, db }) => {
      const parsed = parseNewLabel(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const { name } = parsed.value
      if (isPathDots(name)) return error(400, dotsProblem)
      // Without a color, take the one fewest labels use, so new labels spread over the palette.
      const color =
        parsed.value.color ??
        (
          await db
            .prepare(
              `SELECT value AS color FROM json_each(?) LEFT JOIN labels ON labels.color = value
               GROUP BY value ORDER BY count(labels.name), json_each.key LIMIT 1`,
            )
            .bind(JSON.stringify(labelColors))
            .first<{ color: string }>()
        )?.color
      return retryRefused(async () => {
        const { all, unchanged } = await labelNames(db)
        if (all.some((other) => fold(other) === fold(name))) return error(409, `There's already a label called ${name}`)
        await db.batch([unchanged, db.prepare('INSERT INTO labels (name, color) VALUES (?, ?)').bind(name, color)])
        return Response.json({ name, color }, { status: 201 })
      })
    },
  ],
  ['PATCH', labelPath, changeLabel],
  ['DELETE', labelPath, changeLabel],
]
