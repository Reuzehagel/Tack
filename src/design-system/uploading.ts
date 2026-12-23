// Images on their way into plain text (Textarea). Each stands in the text as a placeholder, "![Uploading name…]()", no
// two alike, until its Markdown takes its place. The outcome is kept for as long as the tab, so a draft that left the
// page meanwhile takes it in when it's shown again.

// A placeholder's Markdown: '' for an upload that failed, null while it's on its way.
const uploads = new Map<string, string | null>()
const fields = new Set<() => void>()

// Whether an image in the text is still on its way: the text isn't ready to be stored.
export const uploading = (text: string) => [...uploads].some(([placeholder, markdown]) => markdown === null && text.includes(placeholder))

export function startUpload(alt: string, text: string) {
  let placeholder = `![Uploading ${alt}…]()`
  for (let count = 2; uploads.has(placeholder) || text.includes(placeholder); count++) placeholder = `![Uploading ${alt} (${count})…]()`
  uploads.set(placeholder, null)
  return placeholder
}

export function endUpload(placeholder: string, markdown: string) {
  uploads.set(placeholder, markdown)
  fields.forEach((takeIn) => takeIn())
}

// The first placeholder in the text whose upload has ended.
export function nextEnded(text: string) {
  for (const [placeholder, markdown] of uploads) {
    const at = markdown === null ? -1 : text.indexOf(placeholder)
    if (markdown !== null && at !== -1) return { at, placeholder, markdown }
  }
}

// A draft kept through a reload without the placeholders of images the reload cut off, which would hold it up for good.
export const withoutLostUploads = (text: string) =>
  text.replace(/!\[Uploading [^\]]*…\]\(\)/g, (placeholder) => (uploads.has(placeholder) ? placeholder : ''))

// Runs takeIn each time an upload ends.
export function onUploadEnd(takeIn: () => void) {
  fields.add(takeIn)
  return () => void fields.delete(takeIn)
}
