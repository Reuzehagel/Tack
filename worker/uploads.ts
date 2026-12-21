// Uploaded files live in R2 (binding UPLOADS) under a random id and are served at /api/uploads/<id>.

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const tooLarge = 'Images can be up to 10 MB'
// An upload's id, a UUID, as a regex source: its route, the sweep that finds it in texts and an imported file read it.
export const uploadId = '[0-9a-f-]{36}'

// The image types an upload may be, told by the file's first bytes, never by what the client claims. SVG is left out:
// it can carry scripts.
const signatures: [type: string, matches: (bytes: Uint8Array) => boolean][] = [
  ['image/png', (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => b[i] === byte)],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a'],
  ['image/webp', (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP'],
]

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))

type UploadCheck = { ok: true; type: string } | { ok: false; status: 413 | 415; error: string }

// The size is answered before the type, so a large file of any kind reads "too large".
export function checkUpload(bytes: Uint8Array): UploadCheck {
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, status: 413, error: tooLarge }
  const type = signatures.find(([, matches]) => matches(bytes))?.[0]
  return type ? { ok: true, type } : { ok: false, status: 415, error: 'Only PNG, JPEG, GIF and WebP images can be uploaded' }
}
