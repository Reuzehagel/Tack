// The oracles' model of the issue keys a text mentions, and of those a description moves (worker/github.oracle.test.ts
// and github-events.oracle.test.ts), kept apart because an oracle file registers its tests when it's imported. Not
// production: nothing in the Worker imports it.

// At every hyphen, the whole run of letters and digits before it must be a listed key in ASCII letters of any case,
// and the whole run after it a number with no leading zero. Outside a branch name, a run right after `/` that isn't in
// capitals is a path (`/issues/tck-1`), not a key.
const wordChar = (c: string) => /^[\p{L}\p{N}]$/u.test(c)
export function keysIn(text: string, projects: string[], branch = false) {
  const chars = [...text]
  const found: string[] = []
  const nearMisses: string[] = []
  // Reach only: the keys left out as paths.
  const paths: string[] = []
  chars.forEach((c, i) => {
    if (c !== '-') return
    let start = i
    while (start > 0 && wordChar(chars[start - 1]!)) start--
    let end = i + 1
    while (end < chars.length && wordChar(chars[end]!)) end++
    const before = chars.slice(start, i).join('')
    const after = chars.slice(i + 1, end).join('')
    const ascii = /^[A-Za-z0-9]+$/.test(before)
    if (ascii && projects.includes(before.toUpperCase()) && /^[1-9][0-9]*$/.test(after)) {
      const path = !branch && chars[start - 1] === '/' && before !== before.toUpperCase()
      ;(path ? paths : found).push(`${before.toUpperCase()}-${after}`)
    }
    // Reach only: a hyphen whose run holds a listed key once compatibility forms fold (the Kelvin sign to K).
    else if (projects.some((key) => before.normalize('NFKC').toUpperCase().includes(key))) nearMisses.push(before)
  })
  return { found, nearMisses, paths }
}

// The keys of a body that move: a key after a closing word, an optional colon and one or more spaces or tabs, or a key
// joined to the moving key before it by a comma, the word "and" or both, with only spaces or tabs around them. Read
// backwards from each key, where production reads forwards.
const CLOSING = ['close', 'closes', 'closed', 'fix', 'fixes', 'fixed', 'resolve', 'resolves', 'resolved', 'complete', 'completes', 'completed']
const blank = (c: string | undefined) => c === ' ' || c === '\t'
const JOINS = [[','], ['and'], [',', 'and'], [',and']]
export function movesIn(text: string, projects: string[]) {
  const chars = [...text]
  const moves: string[] = []
  // Reach only: a word ending in a closing word's letters right before a key's gap that doesn't count.
  let nearMiss = false
  let lastMovingEnd = -1
  let joined = false
  chars.forEach((c, i) => {
    if (c !== '-') return
    let start = i
    while (start > 0 && wordChar(chars[start - 1]!)) start--
    let end = i + 1
    while (end < chars.length && wordChar(chars[end]!)) end++
    const before = chars.slice(start, i).join('')
    const after = chars.slice(i + 1, end).join('')
    if (!(/^[A-Za-z0-9]+$/.test(before) && projects.includes(before.toUpperCase()) && /^[1-9][0-9]*$/.test(after))) return
    const key = `${before.toUpperCase()}-${after}`
    // After a closing word: blanks, then an optional colon touching the word, then the word itself, a whole run.
    let at = start
    while (blank(chars[at - 1])) at--
    const blanks = at < start
    if (chars[at - 1] === ':') at--
    let wordStart = at
    while (wordStart > 0 && wordChar(chars[wordStart - 1]!)) wordStart--
    const word = chars.slice(wordStart, at).join('')
    const closing = blanks && /^[A-Za-z]+$/.test(word) && CLOSING.includes(word.toLowerCase())
    if (!closing && word && CLOSING.some((one) => word.normalize('NFKC').toLowerCase().endsWith(one))) nearMiss = true
    // Joined to the moving key before: the gap's words, split at blanks, are one of the joins.
    const gap = lastMovingEnd < 0 ? null : chars.slice(lastMovingEnd, start).join('')
    const parts = gap === null || /[^ \t,a-zA-Z]/.test(gap) ? null : gap.split(/[ \t]+/).filter(Boolean)
    const join = parts !== null && JOINS.some((one) => one.length === parts.length && one.every((part, n) => part === parts[n]!.toLowerCase()))
    if (join) joined = true
    if (closing || join) {
      moves.push(key)
      lastMovingEnd = end
    }
  })
  return { moves, joined, nearMiss }
}
