import { useRef, useState } from 'react'
import Textarea from '@/design-system/components/textarea'

type EditableTextProps = {
  label: string
  value: string
  onSave: (value: string) => void
  variant: 'heading'
  placeholder?: string
  // One line that can't be empty, like a title: Enter saves, and clearing it puts the old text back.
  singleLine?: boolean
  // The most characters it takes, counted as the Worker counts them (code points, so 😀 is one).
  maxLength?: number
  className?: string
}

// Text that is edited where it's shown. It saves when focus leaves; Escape puts back the saved text.
export default function EditableText({ label, value, onSave, variant, placeholder, singleLine, maxLength, className }: EditableTextProps) {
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
    const next = singleLine ? draft.trim() : draft.trim() ? draft : ''
    if (singleLine && !next) {
      setDraft(value)
      return
    }
    if (next !== value) onSave(next)
  }

  return (
    <Textarea
      variant={variant}
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      onValueChange={(next) => {
        const text = singleLine ? next.replace(/\s*\n\s*/g, ' ') : next
        setDraft(maxLength === undefined ? text : [...text].slice(0, maxLength).join(''))
      }}
      onFocus={() => setEditing(true)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          cancelled.current = true
          setDraft(value)
          event.currentTarget.blur()
        } else if (
          (event.key === 'Enter' && (singleLine || event.metaKey || event.ctrlKey)) ||
          // Ctrl+S (⌘S on a Mac) saves too, instead of opening the browser's save dialog.
          (event.key.toLowerCase() === 's' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey)
        ) {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      className={className}
    />
  )
}
