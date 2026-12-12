// Large pictures shrink in the browser before they upload, so a phone photo doesn't store and load 8 MB.

export const MAX_SIDE = 2560
// A file this small at a size that fits is sent as it is: re-encoding it would save little and can grow it.
const SMALL_ENOUGH = 2 * 1024 * 1024

// The size to draw at: at most MAX_SIDE on the long side, never larger than the original.
export function fitWithin(width: number, height: number) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

// A JPEG stays a JPEG. Any other picture becomes one when it's a photo: opaque, with a PNG over twice its JPEG, which a
// screenshot's flat colors and text never make. Everything else, transparency included, stays PNG.
export const isPhoto = (opaque: boolean, pngBytes: number, jpegBytes: number) => opaque && jpegBytes * 2 < pngBytes

// A GIF stays as it is (a canvas keeps only its first frame), and so does a file the browser can't decode: the
// Worker answers for it. The result is never larger than a file that already fit.
export async function shrinkImage(file: File): Promise<Blob> {
  if (file.type === 'image/gif') return file
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) return file
  const { width, height } = fitWithin(bitmap.width, bitmap.height)
  const fits = width === bitmap.width && height === bitmap.height
  if (fits && file.size <= SMALL_ENOUGH) {
    bitmap.close()
    return file
  }
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')!
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const jpeg = canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
  let shrunk: Blob
  if (file.type === 'image/jpeg') shrunk = await jpeg
  else {
    const png = await canvas.convertToBlob({ type: 'image/png' })
    const opaque = context.getImageData(0, 0, width, height).data.every((value, index) => index % 4 !== 3 || value === 255)
    shrunk = isPhoto(opaque, png.size, (await jpeg).size) ? await jpeg : png
  }
  return fits && shrunk.size >= file.size ? file : shrunk
}
