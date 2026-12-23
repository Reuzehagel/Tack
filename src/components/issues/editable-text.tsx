import { useEffect, useRef, useState } from 'react'
import Button from '@/design-system/components/button'
import Textarea from '@/design-system/components/textarea'
import { toast } from '@/design-system/components/toast'
import type { Saved } from '@/design-system/text-sync'
import { fitText } from '@/design-system/fit-text'

export type EditableTextProps = {
  label: string
  value: string
  // base: the saved text it started from. Resolves to whether it was stored; false means it failed and says why itself,
  // and { current } that someone else changed it to that meanwhile.
  onSave: (value: string, base: string) => Promise<Saved>
  // The most characters it takes, counted as the Worker counts them (code points, so 😀 is one).
  maxLength: number
}

// What was typed, from the first change until it's saved or put back. from: the saved text it started from.
// theirs: what someone else changed that to, while it's asked which to keep.
type Draft = { text: string; from: string; failed?: boolean; theirs?: string }

const oneLine = (text: string) => text.replace(/\s*\n\s*/g, ' ')

// A title edited where it's shown, one line that can't be empty. It saves on Enter, when focus leaves and when the page
// does; Escape, or clearing it, puts back the saved text. Text that failed to save stays, with a button to try again, and so
// does one that someone else changed meanwhile, with a choice between the two.
// Key it by what it names, so a draft can't move to the next one.
export default function EditableText({ label, value, onSave, maxLength }: EditableTextProps) {
  // Null while nothing was typed, even with the cursor in it, so a change from the server shows up.
  const [draft, setDraft] = useState<Draft | null>(null)
  const cancelled = useRef(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const shown = useRef(true)
  const text = draft?.text ?? value

  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false
      return
    }
    // Waits for a choice.
    if (!draft || draft.theirs !== undefined) return
    setDraft(null)
    const next = draft.text.trim()
    if (!next || next === draft.from) return
    // Unless something newer was typed meanwhile.
    send(next, draft.from)
  }

  const send = async (next: string, from: string) => {
    const saved = await onSave(next, from)
    if (saved === true) return
    if (saved === false) return setDraft((current) => current ?? { text: next, from, failed: true })
    const theirs = saved.current
    if (shown.current) return setDraft((current) => ({ text: current?.text ?? next, from: theirs, theirs }))
    toast('Your title wasn’t saved', {
      description: `Someone else changed it to “${theirs}” meanwhile. Yours was “${next}”.`,
      action: { label: 'Use mine', onAction: () => void send(next, theirs) },
    })
  }

  // Going Back takes the field off the page without a blur.
  const latest = useRef(commit)
  useEffect(() => {
    latest.current = commit
  })
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
      latest.current()
    }
  }, [])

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
    if (next.text !== text) setDraft({ text: next.text, from: draft?.from ?? value, theirs: draft?.theirs })
  }

  const conflict = draft?.theirs !== undefined && `Someone else changed this to “${draft.theirs}” while you were writing`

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
      <span role="status" className="sr-only">
        {conflict}
      </span>
      {conflict && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          <span className="wrap-anywhere">{conflict}</span>
          <Button
            size="sm"
            onClick={() => {
              const mine = draft.text.trim()
              setDraft(null)
              if (mine && mine !== draft.from) void send(mine, draft.from)
            }}
          >
            Keep mine
          </Button>
          <Button size="sm" onClick={() => setDraft(null)}>
            Use theirs
          </Button>
        </div>
      )}
    </>
  )
}
