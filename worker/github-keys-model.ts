// The oracles' model of the issue keys a text mentions (worker/github.oracle.test.ts and github-events.oracle.test.ts),
// kept apart because an oracle file registers its tests when it's imported. Not production: nothing in the Worker
// imports it.

// At every hyphen, the whole run of letters and digits before it must be a listed key in ASCII letters of any case,
// and the whole run after it a number with no leading zero.
const wordChar = (c: string) => /^[\p{L}\p{N}]$/u.test(c)
export function keysIn(text: string, projects: string[]) {
  const chars = [...text]
  const found: string[] = []
  const nearMisses: string[] = []
  chars.forEach((c, i) => {
    if (c !== '-') return
    let start = i
    while (start > 0 && wordChar(chars[start - 1]!)) start--
    let end = i + 1
    while (end < chars.length && wordChar(chars[end]!)) end++
    const before = chars.slice(start, i).join('')
    const after = chars.slice(i + 1, end).join('')
    const ascii = /^[A-Za-z0-9]+$/.test(before)
    if (ascii && projects.includes(before.toUpperCase()) && /^[1-9][0-9]*$/.test(after)) found.push(`${before.toUpperCase()}-${after}`)
    // Reach only: a hyphen whose run holds a listed key once compatibility forms fold (the Kelvin sign to K).
    else if (projects.some((key) => before.normalize('NFKC').toUpperCase().includes(key))) nearMisses.push(before)
  })
  return { found, nearMisses }
}
