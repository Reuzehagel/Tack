// What the MCP tools look up besides the app's routes: the names a call uses (people, labels, projects) and the issues
// its keys name. Only what the call needs: GET /api/issues loads every issue with its description, which the app wants
// once and a tool would pay for on each call.
import { type ProjectRow, selectProjects, toProject } from './routes/projects'
import { isOpenIssue, keyOf } from './sql'

export type Names = {
  users: { id: string; name: string }[]
  labels: { name: string }[]
  projects: ReturnType<typeof toProject>[]
}

export async function readNames(db: D1Database): Promise<Names> {
  const [users, labels, projects] = await db.batch<unknown>([
    db.prepare('SELECT id, name FROM users ORDER BY name'),
    db.prepare('SELECT name FROM labels ORDER BY name'),
    db.prepare(`${selectProjects} ORDER BY id`),
  ])
  return {
    users: users!.results as Names['users'],
    labels: labels!.results as Names['labels'],
    projects: (projects!.results as ProjectRow[]).map(toProject),
  }
}

// The issue numbers these keys name, by key as given; a key an issue used to have counts, and one that names nothing is
// left out. The project and number are looked up apart, so issues_by_key finds the issue without reading the others.
export async function issueNumbers(db: D1Database, keys: string[]): Promise<Map<string, number>> {
  const { results } = await db
    .prepare(
      `SELECT value AS key, coalesce(
         (SELECT number FROM projects JOIN issues ON project_id = projects.id AND key_number = CAST(substr(value, instr(value, '-') + 1) AS INTEGER)
          WHERE projects.key = substr(value, 1, instr(value, '-') - 1) AND projects.key || '-' || key_number = value),
         (SELECT issue_number FROM issue_former_keys WHERE issue_former_keys.key = value)) AS number
       FROM json_each(?)`,
    )
    .bind(JSON.stringify(keys.map(normal)))
    .all<{ key: string; number: number | null }>()
  const found = new Map(results.map(({ key, number }) => [key, number]))
  return new Map(keys.flatMap((key) => (found.get(normal(key)) ? [[key, found.get(normal(key))!]] : [])))
}
const normal = (key: string) => key.trim().toUpperCase()

export type Brief = { number: number; key: string; title: string; status: string; parentNumber: number | null }
const selectBriefs = `SELECT number, ${keyOf('issues')} AS key, title, status, parent_number AS parentNumber FROM issues`

// These issues, in brief.
export const briefsOf = async (db: D1Database, numbers: number[]) =>
  (await db.prepare(`${selectBriefs} WHERE number IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(numbers)).all<Brief>()).results

// An issue's parent, sub-issues and the issues it relates to, in brief.
export const familyOf = async (db: D1Database, number: number) =>
  (
    await db
      .prepare(
        `${selectBriefs} WHERE parent_number = ?1 OR number = (SELECT parent_number FROM issues WHERE number = ?1)
           OR number IN (SELECT related_number FROM issue_relations WHERE issue_number = ?1 UNION SELECT issue_number FROM issue_relations WHERE related_number = ?1)
         ORDER BY number`,
      )
      .bind(number)
      .all<Brief>()
  ).results

export type ListFilter = {
  projectIds?: number[]
  parentNumber?: number
  // null: nobody's.
  assigneeId?: string | null
  label?: string
  dueBefore?: string
  status?: string[]
  includeClosed?: boolean
  words: string[]
  limit: number
}
export type Listed = {
  key: string
  title: string
  status: string
  priority: string
  assigneeId: string | null
  dueDate: string | null
  parent: string | null
  labels: string[]
}

// The `limit` most recently updated issues that pass the filter, and how many pass. SQL picks and counts them first, so
// their keys, parents and labels are read for the ones it answers alone.
export async function listIssues(db: D1Database, filter: ListFilter): Promise<{ total: number; issues: Listed[] }> {
  const { words, limit } = filter
  // SQL's lower() knows only ASCII, so a word with any other character is looked for here, in every issue that passes the
  // rest. D1 binds 100 values at most, so of the ASCII ones only the first few go in the SQL.
  const inSql = words.filter((word) => /^[\x20-\x7e]+$/.test(word)).slice(0, 20)
  const wordsHere = words.filter((word) => !inSql.includes(word))
  const where: [string, ...unknown[]][] = []
  if (filter.projectIds) where.push(['issues.project_id IN (SELECT value FROM json_each(?))', JSON.stringify(filter.projectIds)])
  if (filter.parentNumber !== undefined) where.push(['issues.parent_number = ?', filter.parentNumber])
  if (filter.assigneeId !== undefined) where.push(['issues.assignee_id IS ?', filter.assigneeId])
  if (filter.label !== undefined) where.push(['issues.number IN (SELECT issue_number FROM issue_labels WHERE label_name = ?)', filter.label])
  if (filter.dueBefore !== undefined) where.push(['issues.due_date < ?', filter.dueBefore])
  if (filter.status) where.push(['issues.status IN (SELECT value FROM json_each(?))', JSON.stringify(filter.status)])
  else if (!filter.includeClosed) where.push([`issues.${isOpenIssue}`])
  for (const word of inSql) where.push([`instr(${lowered(word)}, ?)`, word])
  const { results } = await db
    .prepare(
      `SELECT page.total, ${keyOf('issues')} AS key, issues.title, issues.status, issues.priority, issues.assignee_id AS assigneeId, issues.due_date AS dueDate,
         CASE WHEN parent.number IS NOT NULL THEN ${keyOf('parent')} END AS parent,
         (SELECT json_group_array(label_name) FROM issue_labels WHERE issue_number = issues.number) AS labels
         ${wordsHere.length ? ', issues.description' : ''}
       FROM (
         SELECT number, ${wordsHere.length ? '0' : 'count(*) OVER ()'} AS total FROM issues
         ${where.length ? `WHERE ${where.map(([sql]) => sql).join(' AND ')}` : ''}
         ${wordsHere.length ? '' : 'ORDER BY updated_at DESC, number LIMIT ?'}
       ) AS page
       JOIN issues ON issues.number = page.number LEFT JOIN issues AS parent ON parent.number = issues.parent_number
       ORDER BY issues.updated_at DESC, issues.number`,
    )
    .bind(...where.flatMap(([, ...binds]) => binds), ...(wordsHere.length ? [] : [limit]))
    .all<Omit<Listed, 'labels'> & { total: number; labels: string; description?: string }>()
  const found = results.filter(({ title, description }) => wordsHere.every((word) => `${title}\n${description}`.toLowerCase().includes(word)))
  return {
    total: wordsHere.length ? found.length : (results[0]?.total ?? 0),
    issues: found.slice(0, limit).map((issue) => ({ ...issue, labels: JSON.parse(issue.labels) as string[] })),
  }
}

// An issue's text in lower case, as far as this ASCII word can tell it from JavaScript's: of all other characters, only
// the Kelvin sign and the dotted capital I become ASCII ones there (k, and i with a combining dot after it).
function lowered(word: string) {
  let text = 'issues.title || char(10) || issues.description'
  if (word.includes('k')) text = `replace(${text}, char(0x212a), 'k')`
  if (word.endsWith('i')) text = `replace(${text}, char(0x130), 'i' || char(0x307))`
  return `lower(${text})`
}
