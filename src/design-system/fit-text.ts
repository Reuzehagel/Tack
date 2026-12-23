// What a field holding at most `max` characters shows after an edit, given its text before, its text after and the caret
// after it. What was typed or pasted is cut to the room left, never in the middle of an emoji; the text around it stays.
// Characters are code points, as the Worker counts them.
export function fitText(before: string, after: string, caret: number, max: number) {
  const length = [...after].length
  if (length <= max) return { text: after, caret }
  const old = [...before]
  // The edit ends at the caret and starts where the text stops matching. At least what the text grew by is new.
  const head = Array.from(after.slice(0, caret))
  const tail = after.slice(caret)
  let start = 0
  while (start < head.length - (length - old.length) && old[start] === head[start]) start++
  let room = max - start - [...tail].length
  let text = head.slice(0, start).join('')
  for (const { segment } of new Intl.Segmenter().segment(head.slice(start).join(''))) {
    room -= [...segment].length
    if (room < 0) break
    text += segment
  }
  return { text: text + tail, caret: text.length }
}

// An edited field's text by fitText, set in the field here: letting React set it moves the caret to the end. For a field
// whose limit the Worker counts in code points; maxLength counts an emoji as two characters or more.
export function fitField(field: HTMLInputElement, before: string, max: number) {
  const next = fitText(before, field.value, field.selectionEnd ?? field.value.length, max)
  if (next.text !== field.value) {
    field.value = next.text
    field.setSelectionRange(next.caret, next.caret)
  }
  return next.text
}
