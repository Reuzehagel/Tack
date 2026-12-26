import type { SentPart } from './issue-parts'
import { textVersion } from './text-version'

// GET /api/documents in parts, by the issue list's protocol and header (worker/issue-parts.ts), so a part's documents are
// in its `issues`. A version is hashed from what the answer says, so nothing has to record that a document changed.

// Documents in one part, by id: few, since each brings its whole text, and enough that the header holds about 5,000.
const PART = 10

// held: the header's value.
export function documentParts<D extends { id: number }>(documents: D[], held: string): SentPart<D>[] {
  const known = new Set(held.split(','))
  const parts = new Map<number, D[]>()
  for (const document of documents.toSorted((a, b) => a.id - b.id)) {
    const id = Math.floor(document.id / PART)
    const part = parts.get(id)
    if (part) part.push(document)
    else parts.set(id, [document])
  }
  return [...parts].map(([id, inPart]) => {
    const version = textVersion(JSON.stringify(inPart))
    return known.has(`${id}:${version}`) ? { id, version } : { id, version, issues: inPart }
  })
}
