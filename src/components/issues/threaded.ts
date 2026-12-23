import { type Issue, isCompleted } from '@/data/issues'

// rails: one per level the row is indented, the nearest last, each whether that level's tree line runs on below this row
// (the issue at that level has a later sibling). At most MAX_LEVELS, so a deep sub-issue keeps its title: the levels
// below read as one. narrowRails: the same at one level, for a list too narrow for more.
export type Threaded = { issue: Issue; rails: boolean[]; narrowRails: boolean[] }

const MAX_LEVELS = 3

// Folds the levels past `levels` into the last one, whose line runs on while the next row is that deep too.
const folded = (rows: { rails: boolean[] }[], index: number, levels: number) => {
  const { rails } = rows[index]!
  return rails.length < levels ? rails : [...rails.slice(0, levels - 1), (rows[index + 1]?.rails.length ?? 0) >= levels]
}

// A list's rows with each sub-issue right below its parent, one level deeper, when its parent is in the same list; a
// sub-issue whose parent isn't stays where the list's order puts it, at the top level. Siblings keep the list's order.
export function threaded(issues: Issue[]): Threaded[] {
  const here = new Set(issues.map((issue) => issue.number))
  const children = new Map<number, Issue[]>()
  for (const issue of issues) {
    if (issue.parentNumber !== null && here.has(issue.parentNumber)) {
      children.set(issue.parentNumber, [...(children.get(issue.parentNumber) ?? []), issue])
    }
  }
  const rows: { issue: Issue; rails: boolean[] }[] = []
  const seen = new Set<number>()
  const visit = (issue: Issue, rails: boolean[]) => {
    if (seen.has(issue.number)) return
    seen.add(issue.number)
    rows.push({ issue, rails })
    const below = (children.get(issue.number) ?? []).filter((child) => !seen.has(child.number))
    below.forEach((child, index) => visit(child, [...rails, index < below.length - 1]))
  }
  for (const issue of issues) if (issue.parentNumber === null || !here.has(issue.parentNumber)) visit(issue, [])
  // A parent loop has no top to start from; its issues still show, rather than vanish.
  for (const issue of issues) visit(issue, [])
  return rows.map(({ issue }, index) => ({ issue, rails: folded(rows, index, MAX_LEVELS), narrowRails: folded(rows, index, 1) }))
}

export function subIssueCounts(issues: Issue[]) {
  const counts = new Map<number, { finished: number; total: number }>()
  for (const issue of issues) {
    if (issue.parentNumber === null) continue
    const count = counts.get(issue.parentNumber) ?? { finished: 0, total: 0 }
    count.total += 1
    if (isCompleted(issue)) count.finished += 1
    counts.set(issue.parentNumber, count)
  }
  return counts
}
