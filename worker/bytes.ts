// Bytes as text and back. Uint8Array's own toBase64, fromBase64 and toHex need Node 25, and a self-hosted Tack runs on
// 24. No imports: Node scripts load this file through auth.ts.

// In pieces: a call takes only so many arguments, fewer than an image has bytes.
export function toBase64(bytes: Uint8Array) {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}
export const toBase64Url = (bytes: Uint8Array) => toBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
// Throws on text that isn't base64. Skips ASCII whitespace.
export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))
export const toHex = (bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
