import { MagnifyingGlassIcon } from '@heroicons/react/16/solid'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
} from '@ui-sdk/react/command'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@ui-sdk/react/dialog'
import { useShortcut, useShortcutHint } from '@ui-sdk/react/shortcuts'
import { fuzzyScore } from '@ui-sdk/react/text-match'
import { type ReactNode, useState } from 'react'
import { cn } from '../cn'
import { raisedSurface } from '../styles'
import Button from './button'
import Kbd from './kbd'

// `value` is unique across the palette. `onSelect` runs as the palette closes.
// `keys` only shows the hint: bind the keys themselves with useShortcut or useKeySequences.
// `prefix` is muted text before the label, like an issue's key; the search matches it too, and `keywords`.
// `detail` is muted text after the label (under it below sm), cut off where the row ends, like the words a search result matched.
export type CommandPaletteItem = {
  value: string
  label: string
  prefix?: string
  detail?: string
  keywords?: string[]
  icon?: ReactNode
  keys?: string[]
  onSelect: () => void
}
export type CommandPaletteGroup = { label: string; items: CommandPaletteItem[] }

export type CommandPaletteProps = {
  groups: CommandPaletteGroup[]
  // Results for the search text, listed after `groups` in the order given: the caller filters and ranks them.
  search?: (query: string) => CommandPaletteGroup[]
  // The search text as it changes, for results that arrive later (comments, from the server).
  onQueryChange?: (query: string) => void
  // Places the Search button that opens it.
  className?: string
}

export default function CommandPalette({ groups, search, onQueryChange, className }: CommandPaletteProps) {
  const hint = useShortcutHint('mod+k')
  const [open, setOpen] = useState(false)
  const [query, setQueryState] = useState('')
  const setQuery = (text: string) => {
    setQueryState(text)
    onQueryChange?.(text)
  }
  const found = search?.(query) ?? []
  // The caller already chose its results, some for text the row doesn't show (an issue's description), so they stay;
  // the actions go through ui-sdk's fuzzy match, the label counting a little more than a keyword.
  const results = new Set(found.flatMap((group) => group.items.map((item) => item.value)))
  const filter = (item: { value: unknown; label: string; keywords?: string[] }, text: string) =>
    results.has(String(item.value)) ||
    Math.max(fuzzyScore(item.label, text), ...(item.keywords ?? []).map((keyword) => fuzzyScore(keyword, text) * 0.95))
  // ui-sdk's own hook, not shortcuts.ts's: it opens over a popup too, where the browser would take Ctrl+K for itself.
  // Bound here, not on the trigger: a trigger's shortcut sleeps while it's hidden, as the sidebar is below md.
  useShortcut('mod+k', () => {
    setQuery('')
    setOpen(true)
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setQuery('')
      }}
    >
      <DialogTrigger render={<Button className={cn('justify-start', className)} aria-keyshortcuts={hint.ariaKeyshortcuts} />}>
        <MagnifyingGlassIcon aria-hidden="true" />
        <span className="flex-1 text-left">Search</span>
        {/* The last key sits 5px from the edge, as from the top, not the button's 10px padding. */}
        {hint.text.split('+').map((key, index, keys) => (
          <Kbd key={key} aria-hidden="true" className={index === keys.length - 1 ? '-mr-1.25' : undefined}>
            {key}
          </Kbd>
        ))}
      </DialogTrigger>
      {/* In the body, not beside the trigger: the sidebar holding it is hidden below md. */}
      <DialogContent
        container={document.body}
        className={cn(
          raisedSurface,
          'fixed inset-x-0 top-24 mx-auto flex h-fit max-h-[calc(100dvh-7rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl p-0 transition-[opacity,scale] duration-150 ease-out backdrop:bg-overlay data-ending-style:opacity-0 motion-safe:data-ending-style:scale-99',
        )}
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command query={query} onQueryChange={setQuery} filter={filter} className="flex min-h-0 flex-col">
          <div className="flex h-12 shrink-0 items-center gap-3 px-4">
            <MagnifyingGlassIcon aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
            <CommandInput
              aria-label="Search commands"
              placeholder="Type a command or search…"
              className="min-w-0 flex-1 bg-transparent text-touch outline-none sm:text-lg placeholder:text-fg-muted"
            />
          </div>
          <CommandEmpty className="px-4 pt-2 pb-6 text-center text-fg-muted not-data-empty:hidden">No results</CommandEmpty>
          <CommandList className="max-h-96 min-h-0 overflow-y-auto overscroll-contain px-2 pb-2">
            {[...groups, ...found].map((group) => (
              <CommandGroup key={group.label}>
                <CommandGroupLabel className="px-2 pt-3 pb-1.5 text-sm text-fg-muted">{group.label}</CommandGroupLabel>
                {group.items.map((item) => (
                  <CommandItem
                    key={item.value}
                    value={item.value}
                    label={item.prefix ? `${item.prefix} ${item.label}` : item.label}
                    keywords={item.keywords}
                    onSelect={() => {
                      setOpen(false)
                      item.onSelect()
                    }}
                    className="flex min-h-9 cursor-default items-center gap-3 rounded-lg px-2 py-1.5 text-base select-none data-disabled:opacity-50 data-highlighted:bg-hover"
                  >
                    {item.icon && <CommandItemIcon className="flex text-fg-muted [&_svg]:size-4">{item.icon}</CommandItemIcon>}
                    {/* An issue list row's key width, so titles start in one column whatever the key's length. */}
                    {item.prefix && <span className="min-w-14 shrink-0 text-sm text-fg-muted tabular-nums">{item.prefix}</span>}
                    {/* Below sm the detail takes its own line: beside the title it showed only a few characters. */}
                    <span className="flex min-w-0 flex-1 max-sm:flex-col sm:items-center sm:gap-3">
                      <span className={item.detail ? 'truncate sm:max-w-3/5 sm:shrink-0' : 'min-w-0 truncate'}>{item.label}</span>
                      {item.detail && <span className="min-w-0 truncate text-sm text-fg-muted sm:flex-1">{item.detail}</span>}
                    </span>
                    {item.keys && (
                      <span className="ml-auto flex gap-1">
                        {item.keys.map((key, index) => (
                          <Kbd key={`${key}-${index}`}>{key}</Kbd>
                        ))}
                      </span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          <div className="flex h-10 shrink-0 items-center gap-4 border-t border-edge bg-panel px-4 text-sm text-fg-muted pointer-coarse:hidden">
            <span className="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              Navigate
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>↵</Kbd>
              Select
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>esc</Kbd>
              Close
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
