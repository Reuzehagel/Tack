import type { Parsed } from './issue-input'

// How a relation reads from one of its two issues. issue_relations stores each pair once (migrations/0012), in the
// direction of 'blocks', 'duplicate-of' and 'related'; 'blocked-by' and 'duplicated-by' are those rows read from the
// other end. Mirrored by RelationType in src/data/issues.ts.
export const relationTypes = ['blocks', 'blocked-by', 'related', 'duplicate-of', 'duplicated-by'] as const
export type RelationType = (typeof relationTypes)[number]

export const inverse: Record<RelationType, RelationType> = {
  blocks: 'blocked-by',
  'blocked-by': 'blocks',
  related: 'related',
  'duplicate-of': 'duplicated-by',
  'duplicated-by': 'duplicate-of',
}

const stored = { blocks: 'blocks', 'duplicate-of': 'duplicate', related: 'related' } as const
type Stored = keyof typeof stored
const isStored = (type: RelationType): type is Stored => type in stored

export type RelationRow = { issueNumber: number; relatedNumber: number; kind: (typeof stored)[Stored] }

// The row that says `number` <type> `other`.
export function relationRow(number: number, type: RelationType, other: number): RelationRow {
  return isStored(type)
    ? { issueNumber: number, relatedNumber: other, kind: stored[type] }
    : { issueNumber: other, relatedNumber: number, kind: stored[inverse[type] as Stored] }
}

// An issue's relations, each as it reads from that issue, out of the rows that name it.
export const relationsOf = (rows: RelationRow[], number: number) =>
  rows.flatMap((row) => {
    if (row.issueNumber !== number && row.relatedNumber !== number) return []
    const type = (Object.keys(stored) as Stored[]).find((key) => stored[key] === row.kind)!
    return row.issueNumber === number ? [{ type, number: row.relatedNumber }] : [{ type: inverse[type], number: row.issueNumber }]
  })

export function parseRelation(body: unknown): Parsed<RelationType> {
  const type = typeof body === 'object' && body !== null && 'type' in body ? body.type : undefined
  if (!relationTypes.includes(type as RelationType)) return { ok: false, error: `type must be one of ${relationTypes.join(', ')}` }
  return { ok: true, value: type as RelationType }
}
