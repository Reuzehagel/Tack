// Uploaded files live in R2 (binding UPLOADS) under a random id and are served at /api/uploads/<id>.

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

// The image types an upload may be, told by the file's first bytes, never by what the client claims. SVG is left out:
// it can carry scripts.
const signatures: [type: string, matches: (bytes: Uint8Array) => boolean][] = [
  ['image/png', (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => b[i] === byte)],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a'],
  ['image/webp', (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP'],
]

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))

export const imageType = (bytes: Uint8Array) => signatures.find(([, matches]) => matches(bytes))?.[0] ?? null
