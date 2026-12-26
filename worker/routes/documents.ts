// Documents: listing, creating, editing (a passage at a time with edit) and deleting them.
import { parseDocumentPatch, parseNewDocument } from '../document-input'
import { checkBase } from '../base-text'
import { documentParts } from '../document-parts'
import { editProblem, editSql } from '../edit'
import { partsHeader } from '../issue-parts'
import { maxContent } from '../limits'
import { retryRefused } from '../refuse'
import { now } from '../sql'
import { nulProblem } from '../text'
import { type Route, error, readJson } from './table'

const documentColumns =
  'id, title, content, icon, color, author_id AS authorId, last_edited_by AS lastEditedBy, created_at AS createdAt, updated_at AS updatedAt'
const selectDocuments = `SELECT ${documentColumns} FROM documents`
const documentPath = /^\/api\/documents\/(\d+)$/

export const documentRoutes: Route[] = [
  [
    'GET',
    '/api/documents',
    async ({ request, db }) => {
      const { results } = await db.prepare(`${selectDocuments} ORDER BY updated_at DESC`).all<{ id: number }>()
      const held = request.headers.get(partsHeader)
      return Response.json(held === null ? results : { parts: documentParts(results, held) })
    },
  ],

  [
    'POST',
    '/api/documents',
    async ({ request, db, user }) => {
      const parsed = parseNewDocument(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const badTitle = nulProblem('title', parsed.value.title)
      if (badTitle) return error(400, badTitle)
      const created = await db
        .prepare(
          `INSERT INTO documents (title, content, icon, color, author_id, last_edited_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING ${documentColumns}`,
        )
        .bind(parsed.value.title, parsed.value.content, parsed.value.icon, parsed.value.color, user.id, user.id)
        .first()
      return Response.json(created, { status: 201 })
    },
  ],

  [
    'GET',
    documentPath,
    async ({ db, params }) => {
      const found = await db.prepare(`${selectDocuments} WHERE id = ?`).bind(Number(params[0])).first()
      return found ? Response.json(found) : error(404, 'No such document')
    },
  ],

  [
    'PATCH',
    documentPath,
    async ({ request, db, user, params }) => {
      const parsed = parseDocumentPatch(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const badTitle = nulProblem('title', parsed.value.title)
      if (badTitle) return error(400, badTitle)
      // Only the parsed fields, whose names are DocumentInput's own, end up in SET. ?1 and ?2 are the edit's.
      const { edit, ...change } = parsed.value
      const fields = Object.entries(change)
      const sql = edit && editSql('content', edit, maxContent)
      const set = [...fields.map(([field], i) => `${field} = ?${i + 3}`), ...(sql ? [`content = ${sql.text}`] : [])]
      const id = Number(params[0])
      const update = db
        .prepare(
          `UPDATE documents SET ${set.join(', ')}, last_edited_by = ?${fields.length + 3}, updated_at = ${now}
           WHERE id = ?${fields.length + 4}${sql ? ` AND ${sql.applies}` : ''} RETURNING ${documentColumns}`,
        )
        .bind(edit?.old ?? null, edit?.new ?? null, ...fields.map(([, value]) => value), user.id, id)
      const saved = await retryRefused(async () => {
        const base = await checkBase(db, request, 'documents WHERE id', id, { title: change.title, content: change.content })
        return base.answer ?? (await db.batch([...base.guards, update])).at(-1)!.results[0]
      })
      if (saved instanceof Response) return saved
      if (saved) return Response.json(saved)
      const problem = edit && (await editProblem(db, 'documents WHERE id', 'content', id, edit, maxContent))
      return problem ? error(400, problem) : error(404, 'No such document')
    },
  ],

  [
    'DELETE',
    documentPath,
    async ({ db, params }) => {
      const id = Number(params[0])
      const [deleted] = await db.batch([
        db.prepare('DELETE FROM documents WHERE id = ? RETURNING id').bind(id),
        db.prepare('DELETE FROM issue_documents WHERE document_id = ?').bind(id),
      ])
      return deleted!.results.length > 0 ? new Response(null, { status: 204 }) : error(404, 'No such document')
    },
  ],
]
