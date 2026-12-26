// GET /api/issues in parts, so a tab that polls it downloads only what changed. A tab sends the versions of the parts it
// holds in this header (or `none`), and the answer leaves out the issues of the parts it already has. Without the header
// the answer is every issue. A part's version changes in the transaction of any write that changes what the answer says of
// its issues, by triggers (migration 0044), so a part the tab holds is answered without reading its issues.
export const partsHeader = 'x-tack-parts'

// Issues in one part, by number: small enough that one change sends little, big enough that the header stays short.
// Migration 0044's triggers hold it too.
export const PART = 100
// Browsers, Cloudflare and Node all take a header this long; past it (about 50,000 issues) the tab asks for everything.
const LONGEST = 12_000

export type Part<I> = { id: number; version: string; issues: I[] }
export type SentPart<I> = Omit<Part<I>, 'issues'> & { issues?: I[] }

export function heldParts(parts: Part<unknown>[]) {
  const held = parts.map(({ id, version }) => `${id}:${version}`).join(',') || 'none'
  return held.length > LONGEST ? 'none' : held
}

// Every part's version, and whether the tab lacks it (`stale`). ?1: the header's value split at its commas, as JSON.
// ?2: starts every version, so a Worker that says something else of an issue sends every part again.
export const partVersions = `SELECT id, ?2 || version AS version, id || ':' || ?2 || version NOT IN (SELECT value FROM json_each(?1)) AS stale FROM issue_parts`
export type PartVersion = { id: number; version: string; stale: number }

// issues: at least every one in the stale parts, in the order of their numbers.
export function partsToSend<I extends { number: number }>(versions: PartVersion[], issues: I[]): SentPart<I>[] {
  const inParts = new Map<number, I[]>()
  for (const issue of issues) {
    const id = Math.floor(issue.number / PART)
    const part = inParts.get(id)
    if (part) part.push(issue)
    else inParts.set(id, [issue])
  }
  return versions.map(({ id, version, stale }) => (stale ? { id, version, issues: inParts.get(id) ?? [] } : { id, version }))
}

// The parts after an answer: a part sent without its issues is the one already held.
export function mergeParts<I>(held: Part<I>[], sent: SentPart<I>[]): Part<I>[] {
  const before = new Map(held.map((part) => [part.id, part]))
  return sent.map((part) => (part.issues ? { ...part, issues: part.issues } : before.get(part.id)!))
}
