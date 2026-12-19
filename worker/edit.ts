import type { Edit } from './issue-input'

// The characters JavaScript's trim() takes off, by code point: the text before an added paragraph loses them at its end.
const whitespace = `char(${[9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279].join(', ')})`

// old occurring exactly once in column, overlaps counted, so 'aa' occurs twice in 'aaa'.
const once = (column: string) => `instr(${column}, ?1) > 0 AND instr(substr(${column}, instr(${column}, ?1) + 1), ?1) = 0`

// An edit of a text column as SQL, in one statement so a change saved meanwhile is kept: the edited text, and the
// condition for writing it. The statement binds ?1 to old (null without one) and ?2 to new.
export function editSql(column: string, edit: Edit, max: number) {
  const text =
    edit.old === undefined
      ? `CASE WHEN trim(${column}, ${whitespace}) = '' THEN ?2 ELSE rtrim(${column}, ${whitespace}) || char(10, 10) || ?2 END`
      : `replace(${column}, ?1, ?2)`
  return { text, applies: `${edit.old === undefined ? '' : `${once(column)} AND `}length(${text}) <= ${max}` }
}

// Why an edit that editSql's condition stopped didn't apply to the row `from` finds by id (like 'issues WHERE number'),
// or undefined when there's no row.
export async function editProblem(db: D1Database, from: string, column: string, id: number, edit: Edit, max: number) {
  const row = await db
    .prepare(`SELECT instr(${column}, ?1) > 0 AS found, ${once(column)} AS single FROM ${from} = ?2`)
    .bind(edit.old ?? null, id)
    .first<{ found: number | null; single: number | null }>()
  if (!row) return undefined
  if (edit.old !== undefined && !row.found) return "edit.old doesn't occur in the text"
  if (edit.old !== undefined && !row.single) return 'edit.old occurs more than once; include more of the text around it'
  return `${column} must be at most ${max} characters`
}
