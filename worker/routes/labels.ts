// Labels: creating, renaming, recoloring and deleting them. Which issues carry them is the issue PATCH (issues.ts).
import { labelColors, parseLabelPatch, parseNewLabel } from '../issue-input'
import { type Context, type Route, error, readJson } from './table'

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
  if (to !== name && (await db.prepare('SELECT 1 FROM labels WHERE name = ? COLLATE NOCASE AND name <> ?').bind(to, name).first())) {
    return error(409, `There's already a label called ${to}`)
  }
  // labels.name is the key issue_labels points at, with no ON UPDATE, so a rename adds the new label, moves the links
  // and drops the old one, in one batch. The activity's past label events keep the old name.
  await db.batch(
    to === name
      ? [db.prepare('UPDATE labels SET color = ? WHERE name = ?').bind(color, name)]
      : [
          db.prepare('INSERT INTO labels (name, color) VALUES (?, ?)').bind(to, color),
          db.prepare('UPDATE issue_labels SET label_name = ? WHERE label_name = ?').bind(to, name),
          db.prepare('DELETE FROM labels WHERE name = ?').bind(name),
        ],
  )
  return Response.json({ name: to, color })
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
      if (await db.prepare('SELECT 1 FROM labels WHERE name = ? COLLATE NOCASE').bind(name).first()) {
        return error(409, `There's already a label called ${name}`)
      }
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
      const created = await db.prepare('INSERT INTO labels (name, color) VALUES (?, ?) RETURNING name, color').bind(name, color).first()
      return Response.json(created, { status: 201 })
    },
  ],
  ['PATCH', labelPath, changeLabel],
  ['DELETE', labelPath, changeLabel],
]
