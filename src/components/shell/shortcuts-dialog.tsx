import { useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/design-system/components/dialog'
import EmptyState from '@/design-system/components/empty-state'
import Input from '@/design-system/components/input'
import Kbd from '@/design-system/components/kbd'
import { keyLabels } from '@/design-system/shortcuts'

// `keys` as useShortcut takes them ("mod+k") or useKeySequences ("g i").
export type ShortcutGroup = { label: string; rows: { label: string; keys: string }[] }

// Every shortcut, with a search; the route gathers them, as the shell holds no issue parts.
export default function ShortcutsDialog({
  groups,
  open,
  onOpenChange,
}: {
  groups: ShortcutGroup[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const typed = query.trim().toLowerCase()
  const shown = groups
    .map((group) => ({ ...group, rows: group.rows.filter((row) => row.label.toLowerCase().includes(typed)) }))
    .filter((group) => group.rows.length > 0)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery('')
        onOpenChange(next)
      }}
    >
      <DialogContent size="lg" container={document.body}>
        {/* A height of its own, so the dialog doesn't shrink while the search narrows it. */}
        <div className="flex h-[min(36rem,calc(100dvh-6rem))] flex-col gap-4">
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <Input
            autoFocus
            type="search"
            aria-label="Search shortcuts"
            placeholder="Search shortcuts…"
            value={query}
            onValueChange={setQuery}
            className="w-full shrink-0"
          />
          <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2">
            {shown.length === 0 && <EmptyState>No shortcuts match.</EmptyState>}
            <div className="gap-8 sm:columns-2">
              {shown.map((group) => (
                <section key={group.label} aria-label={group.label} className="mb-5 break-inside-avoid">
                  <h3 className="pb-1 text-sm text-fg-muted">{group.label}</h3>
                  <dl>
                    {group.rows.map((row) => (
                      <div key={row.label} className="flex h-7 items-center justify-between gap-3">
                        <dt className="min-w-0 truncate">{row.label}</dt>
                        <dd className="flex shrink-0 gap-1">
                          {keyLabels(row.keys).map((key, index) => (
                            <Kbd key={`${key}-${index}`}>{key}</Kbd>
                          ))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
