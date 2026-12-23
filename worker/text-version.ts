// A save of a whole text can say which text it started from, as `<field> <version>` in this header, like
// `description 12-1x9k2`. The route then refuses it once that text has changed (worker/base-text.ts).
export const baseHeader = 'x-tack-base'

// A short hash of a text, without the space around it, which editors drop. Not crypto.subtle: the app needs the answer
// at once while its page closes, and on a self-hosted server without HTTPS browsers don't offer it.
export function textVersion(text: string) {
  const trimmed = text.trim()
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${trimmed.length}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`
}
