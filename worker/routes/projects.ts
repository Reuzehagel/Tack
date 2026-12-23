// Projects: creating, renaming, rekeying, archiving and deleting them. Issues are listed with them (issues.ts).
import { parseNewProject, parseProjectPatch } from '../issue-input'
import { refuseWhen, retryRefused } from '../refuse'
import { nulProblem } from '../text'
import { type Route, error, readJson } from './table'

export const selectProjects = `SELECT id, name, key, archived, (SELECT json_group_array(key) FROM project_former_keys WHERE project_id = projects.id) AS formerKeys
  FROM projects`
export type ProjectRow = { id: number; name: string; key: string; archived: number; formerKeys: string }
export const toProject = (row: ProjectRow) => ({ ...row, archived: row.archived === 1, formerKeys: JSON.parse(row.formerKeys) as string[] })
const getProject = async (db: D1Database, id: number) => {
  const row = await db.prepare(`${selectProjects} WHERE id = ?`).bind(id).first<ProjectRow>()
  return row && toProject(row)
}

// A key is taken when another project has it or had it, or an issue once had a key under it (WEB-3 lives on as a
// former key after its project was deleted), unless that issue's key came from this project: a project can take its
// own old key back. Its numbers are never reused, so its new keys can't name an issue that moved away.
const takenKey = `SELECT 1 FROM projects WHERE key = ?1 AND id IS NOT ?2
       UNION ALL SELECT 1 FROM project_former_keys WHERE key = ?1 AND project_id IS NOT ?2
       UNION ALL SELECT 1 FROM issue_former_keys WHERE substr(key, 1, length(?1) + 1) = ?1 || '-'
         AND NOT EXISTS (SELECT 1 FROM projects WHERE key = ?1 AND id IS ?2 UNION ALL SELECT 1 FROM project_former_keys WHERE key = ?1 AND project_id IS ?2)`
const keyTaken = async (db: D1Database, key: string, projectId: number | null = null) =>
  (await db.prepare(takenKey).bind(key, projectId).first()) !== null

const keyTakenMessage = (key: string) => `The key ${key} is taken: another project has it or once had it`

// Issues need a project to go to, so the last open one can't be archived or deleted.
const otherOpenProject = 'SELECT 1 FROM projects WHERE archived = 0 AND id <> ?'
const lastOpenProject = async (db: D1Database, id: number) => (await db.prepare(otherOpenProject).bind(id).first()) === null
// Checked again in the batch that archives or deletes one, so two at once can't close both.
const unlessLastOpen = (db: D1Database, id: number) => refuseWhen(db, `NOT EXISTS (${otherOpenProject})`, id)

const projectPath = /^\/api\/projects\/(\d+)$/

export const projectRoutes: Route[] = [
  [
    'POST',
    '/api/projects',
    async ({ request, db }) => {
      const parsed = parseNewProject(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const { name, key } = parsed.value
      const badName = nulProblem('name', name)
      if (badName) return error(400, badName)
      return retryRefused(async () => {
        if (await keyTaken(db, key)) return error(409, keyTakenMessage(key))
        const [, created] = await db.batch<{ id: number }>([
          refuseWhen(db, `EXISTS (${takenKey})`, key, null),
          db.prepare('INSERT INTO projects (name, key) VALUES (?, ?) RETURNING id').bind(name, key),
        ])
        return Response.json(await getProject(db, created!.results[0]!.id), { status: 201 })
      })
    },
  ],

  // Renames, rekeys, archives or unarchives a project. A new key renames its issues' keys too (they're built from it),
  // so their old keys and its own go to the former keys that keep old links working; taking an old key back drops
  // those that are current again.
  [
    'PATCH',
    projectPath,
    async ({ request, db, params }) => {
      const parsed = parseProjectPatch(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const id = Number(params[0])
      const badName = nulProblem('name', parsed.value.name)
      if (badName) return error(400, badName)
      return retryRefused(async () => {
        const project = await getProject(db, id)
        if (!project) return error(404, 'No such project')
        const { name, key, archived } = parsed.value
        const rekey = key !== undefined && key !== project.key
        if (rekey && (await keyTaken(db, key, id))) return error(409, keyTakenMessage(key))
        if (archived && !project.archived && (await lastOpenProject(db, id))) return error(409, "The last open project can't be archived")
        await db.batch([
          ...(archived && !project.archived ? [unlessLastOpen(db, id)] : []),
          ...(rekey
            ? [
                refuseWhen(db, `EXISTS (${takenKey}) OR NOT EXISTS (SELECT 1 FROM projects WHERE id = ?2 AND key = ?3)`, key, id, project.key),
                db
                  .prepare(
                    "INSERT OR REPLACE INTO issue_former_keys (key, issue_number) SELECT ? || '-' || key_number, number FROM issues WHERE project_id = ?",
                  )
                  .bind(project.key, id),
                db.prepare('INSERT OR REPLACE INTO project_former_keys (key, project_id) VALUES (?, ?)').bind(project.key, id),
                db.prepare('DELETE FROM project_former_keys WHERE key = ?').bind(key),
                db
                  .prepare("DELETE FROM issue_former_keys WHERE key IN (SELECT ? || '-' || key_number FROM issues WHERE project_id = ?)")
                  .bind(key, id),
              ]
            : []),
          db
            .prepare('UPDATE projects SET name = coalesce(?, name), key = coalesce(?, key), archived = coalesce(?, archived) WHERE id = ?')
            .bind(name ?? null, key ?? null, archived === undefined ? null : Number(archived), id),
        ])
        return Response.json(await getProject(db, id))
      })
    },
  ],

  // Only a project with no issues can go; one with issues can be archived instead. Keys its issues had before they
  // moved away stay in issue_former_keys, so keyTaken keeps those reserved.
  [
    'DELETE',
    projectPath,
    async ({ db, params }) => {
      const id = Number(params[0])
      return retryRefused(async () => {
        if (!(await getProject(db, id))) return error(404, 'No such project')
        if (await db.prepare('SELECT 1 FROM issues WHERE project_id = ?').bind(id).first())
          return error(409, 'Only a project with no issues can be deleted; archive it instead')
        if (await lastOpenProject(db, id)) return error(409, "The last open project can't be deleted")
        await db.batch([
          unlessLastOpen(db, id),
          refuseWhen(db, 'EXISTS (SELECT 1 FROM issues WHERE project_id = ?)', id),
          db.prepare('DELETE FROM project_former_keys WHERE project_id = ?').bind(id),
          db.prepare('DELETE FROM projects WHERE id = ?').bind(id),
        ])
        return new Response(null, { status: 204 })
      })
    },
  ],
]
