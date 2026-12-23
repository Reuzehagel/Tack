// The longest run of items `a` and `b` share, in order, as pairs of indexes.
export function shared<T>(a: readonly T[], b: readonly T[], same: (a: T, b: T) => boolean = Object.is): [number, number][] {
  let start = 0
  while (start < a.length && start < b.length && same(a[start]!, b[start]!)) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && same(a[a.length - 1 - end]!, b[b.length - 1 - end]!)) end++
  const rows = a.length - start - end
  const columns = b.length - start - end
  const equal = Array.from({ length: rows * columns }, (_, index) => same(a[start + Math.floor(index / columns)]!, b[start + (index % columns)]!))
  // best[row][column]: how many pairs the rest of both can still make from there.
  const width = columns + 1
  const best = new Uint32Array((rows + 1) * width)
  for (let row = rows - 1; row >= 0; row--) {
    for (let column = columns - 1; column >= 0; column--) {
      best[row * width + column] = equal[row * columns + column]
        ? best[(row + 1) * width + column + 1]! + 1
        : Math.max(best[(row + 1) * width + column]!, best[row * width + column + 1]!)
    }
  }
  const pairs: [number, number][] = Array.from({ length: start }, (_, index) => [index, index])
  for (let row = 0, column = 0; row < rows && column < columns;) {
    if (equal[row * columns + column]) pairs.push([start + row++, start + column++])
    else if (best[(row + 1) * width + column]! >= best[row * width + column + 1]!) row++
    else column++
  }
  for (let index = end; index > 0; index--) pairs.push([a.length - index, b.length - index])
  return pairs
}

// What turns `from` into `to`: each stretch of `from` (from start to end, empty for an insertion) and what replaces it.
export type Change<T> = { start: number; end: number; items: T[] }

export function changes<T>(from: readonly T[], to: readonly T[], same?: (a: T, b: T) => boolean): Change<T>[] {
  const found: Change<T>[] = []
  let [a, b] = [0, 0]
  for (const [nextA, nextB] of [...shared(from, to, same), [from.length, to.length] as const]) {
    if (nextA > a || nextB > b) found.push({ start: a, end: nextA, items: to.slice(b, nextB) })
    ;[a, b] = [nextA + 1, nextB + 1]
  }
  return found
}

const touch = <T>(a: Change<T>, b: Change<T>) => {
  // Two additions at one spot both fit, and so does an addition beside a change; one inside a change doesn't.
  if (a.start === a.end) return a.start > b.start && a.start < b.end
  if (b.start === b.end) return b.start > a.start && b.start < a.end
  return a.start < b.end && b.start < a.end
}

// `mine` and `theirs`, both edited from `base`, as one text holding both edits, line by line. Undefined when they
// changed the same lines differently, which only a person can settle.
export function mergeText(...texts: [base: string, mine: string, theirs: string]): string | undefined {
  const [base, mine, theirs] = texts.map((text) => text.replace(/\r\n?/g, '\n')) as typeof texts
  if (mine === theirs || theirs === base) return mine
  if (mine === base) return theirs
  const lines = base.split('\n')
  const own = changes(lines, mine.split('\n'))
  const other = changes(lines, theirs.split('\n')).filter(
    (change) => !own.some((one) => one.start === change.start && one.end === change.end && one.items.join('\n') === change.items.join('\n')),
  )
  if (own.some((one) => other.some((change) => touch(one, change)))) return undefined
  // From the end back, so the earlier positions stay true. At one spot theirs goes first, then mine.
  const all = [...other, ...own].sort((a, b) => a.start - b.start || a.end - b.end)
  for (const { start, end, items } of all.reverse()) lines.splice(start, end - start, ...items)
  return lines.join('\n')
}
