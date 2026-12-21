import { type Issue, isCompleted } from '@/data/issues'

// rails: one per parent above it in the list, the nearest last, each whether that level's tree line runs on below
// this row (the issue at that level has a later sibling).
export type Threaded = { issue: Issue; rails: boolean[] }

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
  const rows: Threaded[] = []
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
  return rows
}

// Each parent's sub-issues: how many, and how many of them are finished.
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
