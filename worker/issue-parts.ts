import { textVersion } from './text-version'

// GET /api/issues in parts, so a tab that polls it downloads only what changed. A tab sends the versions of the parts it
// holds in this header (or `none`), and the answer leaves out the issues of the parts it already has. Without the header
// the answer is every issue. Versions are of what the answer says, so nothing has to record that an issue changed.
export const partsHeader = 'x-tack-parts'

// Issues in one part, by number: small enough that one change sends little, big enough that the header stays short.
const PART = 100
// Browsers, Cloudflare and Node all take a header this long; past it (about 50,000 issues) the tab asks for everything.
const LONGEST = 12_000

export type Part<I> = { id: number; version: string; issues: I[] }
export type SentPart<I> = Omit<Part<I>, 'issues'> & { issues?: I[] }

export function heldParts(parts: Part<unknown>[]) {
  const held = parts.map(({ id, version }) => `${id}:${version}`).join(',') || 'none'
  return held.length > LONGEST ? 'none' : held
}

// `issues` in the order of their numbers. held: the header's value.
export function partsToSend<I extends { number: number }>(issues: I[], held: string): SentPart<I>[] {
  const known = new Set(held.split(','))
  const parts = new Map<number, I[]>()
  for (const issue of issues) {
    const id = Math.floor(issue.number / PART)
    const part = parts.get(id)
    if (part) part.push(issue)
    else parts.set(id, [issue])
  }
  return [...parts].map(([id, inPart]) => {
    const version = textVersion(JSON.stringify(inPart))
    return known.has(`${id}:${version}`) ? { id, version } : { id, version, issues: inPart }
  })
}

// The parts after an answer: a part sent without its issues is the one already held.
export function mergeParts<I>(held: Part<I>[], sent: SentPart<I>[]): Part<I>[] {
  const before = new Map(held.map((part) => [part.id, part]))
  return sent.map((part) => (part.issues ? { ...part, issues: part.issues } : before.get(part.id)!))
}
