import { useEffect, useRef, useState } from 'react'
import Button from '@/design-system/components/button'
import Textarea from '@/design-system/components/textarea'
import { fitText } from './fit-text'

type EditableTextProps = {
  label: string
  value: string
  // Resolves to whether it was stored; false means it failed and says why itself.
  onSave: (value: string) => Promise<boolean>
  // The most characters it takes, counted as the Worker counts them (code points, so 😀 is one).
  maxLength: number
}

// What was typed, from the first change until it's saved or put back. from: the saved text it started from.
type Draft = { text: string; from: string; failed?: boolean }

const oneLine = (text: string) => text.replace(/\s*\n\s*/g, ' ')

// A title edited where it's shown, one line that can't be empty. It saves on Enter, when focus leaves and when the page
// does; Escape, or clearing it, puts back the saved text. Text that failed to save stays, with a button to try again.
// Key it by what it names, so a draft can't move to the next one.
export default function EditableText({ label, value, onSave, maxLength }: EditableTextProps) {
  // Null while nothing was typed, even with the cursor in it, so a change from the server shows up.
  const [draft, setDraft] = useState<Draft | null>(null)
  const cancelled = useRef(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const text = draft?.text ?? value

  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false
      return
    }
    if (!draft) return
    setDraft(null)
    const next = draft.text.trim()
    if (!next || next === draft.from) return
    // Unless something newer was typed meanwhile.
    onSave(next).then((saved) => saved || setDraft((current) => current ?? { text: next, from: draft.from, failed: true }))
  }

  // Going Back takes the field off the page without a blur.
  const latest = useRef(commit)
  useEffect(() => {
    latest.current = commit
  })
  useEffect(() => () => latest.current(), [])

  const change = (typed: string) => {
    const input = field.current!
    const caret = input.selectionEnd
    const start = oneLine(typed.slice(0, caret))
    const next = fitText(text, start + oneLine(typed.slice(caret)), start.length, maxLength)
    // Set here, or React would set it and move the caret to the end.
    if (next.text !== typed) {
      input.value = next.text
      input.setSelectionRange(next.caret, next.caret)
    }
    if (next.text !== text) setDraft({ text: next.text, from: draft?.from ?? value })
  }

  return (
    <>
      <Textarea
        ref={field}
        variant="heading"
        aria-label={label}
        value={text}
        onValueChange={change}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            cancelled.current = true
            setDraft(null)
            event.currentTarget.blur()
          } else if (
            event.key === 'Enter' ||
            // Ctrl+S (⌘S on a Mac) saves too, instead of opening the browser's save dialog.
            (event.key.toLowerCase() === 's' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey)
          ) {
            event.preventDefault()
            event.currentTarget.blur()
          }
        }}
        className="w-full"
      />
      {draft?.failed && (
        <div className="flex items-center gap-2 text-sm text-fg-danger">
          Not saved
          <Button size="sm" onClick={commit}>
            Try again
          </Button>
        </div>
      )}
    </>
  )
}
