import { useRef, useState } from 'react'
import Textarea from '@/design-system/components/textarea'

type EditableTextProps = {
  label: string
  value: string
  onSave: (value: string) => void
  // The most characters it takes, counted as the Worker counts them (code points, so 😀 is one).
  maxLength: number
}

// A title edited where it's shown, one line that can't be empty. It saves on Enter and when focus leaves; Escape, or
// clearing it, puts back the saved text.
export default function EditableText({ label, value, onSave, maxLength }: EditableTextProps) {
  const [draft, setDraft] = useState(value)
  const [editing, setEditing] = useState(false)
  const cancelled = useRef(false)

  // While not editing, follow the saved value, so a change from the server shows up.
  if (!editing && draft !== value) setDraft(value)

  const commit = () => {
    setEditing(false)
    if (cancelled.current) {
      cancelled.current = false
      return
    }
    const next = draft.trim()
    if (!next) setDraft(value)
    else if (next !== value) onSave(next)
  }

  return (
    <Textarea
      variant="heading"
      aria-label={label}
      value={draft}
      onValueChange={(next) => setDraft([...next.replace(/\s*\n\s*/g, ' ')].slice(0, maxLength).join(''))}
      onFocus={() => setEditing(true)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          cancelled.current = true
          setDraft(value)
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
  )
}
