import { CheckIcon, ChevronRightIcon, MagnifyingGlassIcon } from '@heroicons/react/16/solid'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
  CommandPage,
} from '@ui-sdk/react/command'
import { Dialog, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { useShortcut, useShortcutHint } from '@ui-sdk/react/shortcuts'
import { fuzzyScore } from '@ui-sdk/react/text-match'
import { type ReactNode, useState } from 'react'
import { cn } from '../cn'
import { raisedSurface } from '../styles'
import Button from './button'
import Kbd from './kbd'

// `value` is unique across the palette. `onSelect` runs as the palette closes; with `page` it opens that page instead.
// `keys` only shows the hint: bind the keys themselves with useShortcut or useKeySequences.
// `prefix` is muted text before the label, like an issue's key; the search matches it too, and `keywords`.
// `detail` is muted text after the label (under it below sm), cut off where the row ends, like the words a search result matched.
// `checked` marks what's chosen now, `digit` is a key that picks the row while the search is empty, and `keepOpen`
// leaves the palette open, for picking several. `onSearch` lists it only once something is typed.
export type CommandPaletteItem = {
  value: string
  label: string
  prefix?: string
  detail?: string
  keywords?: string[]
  icon?: ReactNode
  keys?: string[]
  checked?: boolean
  digit?: string
  keepOpen?: boolean
  onSearch?: boolean
  page?: string
  onSelect?: () => void
}
export type CommandPaletteGroup = { label: string; items: CommandPaletteItem[] }

// A step of its own, like the statuses to pick from: `title` names it and shows in the search field. `search` is as the
// palette's own.
export type CommandPalettePage = {
  title: string
  groups: CommandPaletteGroup[]
  search?: (query: string) => CommandPaletteGroup[]
  emptyText?: string
}

export type CommandPaletteProps = {
  // null while closed; [] on the first page, else the pages opened, the last one showing. Opened straight on a page, as
  // by its shortcut, Escape there closes the palette instead of going back to a page nobody saw.
  open: string[] | null
  onOpenChange: (open: string[] | null) => void
  groups: CommandPaletteGroup[]
  pages?: Record<string, CommandPalettePage>
  // What the commands act on, like the issue on screen, above the search field.
  context?: ReactNode
  // Results for the search text on the first page, listed after `groups` in the order given: the caller filters and
  // ranks them.
  search?: (query: string) => CommandPaletteGroup[]
  // The search text as it changes, for results that arrive later (comments, from the server).
  onQueryChange?: (query: string) => void
  // Where focus goes as it closes; where it was before, without it or when it finds nothing.
  finalFocus?: () => HTMLElement | null | undefined
}

// The button that opens the palette, for a sidebar.
export function CommandPaletteButton({ onClick, className }: { onClick: () => void; className?: string }) {
  const hint = useShortcutHint('mod+k')
  return (
    <Button className={cn('justify-start', className)} aria-haspopup="dialog" aria-keyshortcuts={hint.ariaKeyshortcuts} onClick={onClick}>
      <MagnifyingGlassIcon aria-hidden="true" />
      <span className="flex-1 text-left">Search</span>
      {/* The last key sits 5px from the edge, as from the top, not the button's 10px padding. */}
      {hint.text.split('+').map((key, index, keys) => (
        <Kbd key={key} aria-hidden="true" className={index === keys.length - 1 ? '-mr-1.25' : undefined}>
          {key}
        </Kbd>
      ))}
    </Button>
  )
}

export default function CommandPalette({ open, onOpenChange, groups, pages = {}, context, search, onQueryChange, finalFocus }: CommandPaletteProps) {
  const [query, setQueryState] = useState('')
  // How many pages it was opened on, and the last thing it showed, which stays through its closing animation.
  const [entry, setEntry] = useState(0)
  const [shown, setShown] = useState<string[]>([])
  const [wasOpen, setWasOpen] = useState(false)
  const [highlighted, setHighlighted] = useState<string | null>(null)
  if (open && open !== shown) {
    setShown(open)
    // A step starts on what's chosen now, so Enter straight away changes nothing, and anything else on its first row.
    const next = open.length ? pages[open.at(-1)!] : { groups, search }
    const items = [...(next?.groups ?? []), ...(next?.search?.('') ?? [])].flatMap((group) => group.items).filter((item) => !item.onSearch)
    setHighlighted((items.find((item) => item.checked && !item.keepOpen) ?? items[0])?.value ?? null)
  }
  if (!!open !== wasOpen) {
    setWasOpen(!!open)
    if (open) {
      setEntry(open.length)
      setQueryState('')
    }
  }
  const setQuery = (text: string) => {
    setQueryState(text)
    onQueryChange?.(text)
  }
  const name = shown.at(-1)
  const page = name === undefined ? undefined : pages[name]
  const found = (page ? page.search : search)?.(query) ?? []
  const listed = (page?.groups ?? groups).map((group) => ({ ...group, items: group.items.filter((item) => !item.onSearch || query.trim()) }))
  // The caller already chose its results, some for text the row doesn't show (an issue's description), so they stay;
  // the actions go through ui-sdk's fuzzy match, the label counting a little more than a keyword.
  const results = new Set(found.flatMap((group) => group.items.map((item) => item.value)))
  const filter = (item: { value: unknown; label: string; keywords?: string[] }, text: string) =>
    results.has(String(item.value)) ||
    Math.max(fuzzyScore(item.label, text), ...(item.keywords ?? []).map((keyword) => fuzzyScore(keyword, text) * 0.95))
  // ui-sdk's own hook, not shortcuts.ts's: it opens over a popup too, where the browser would take Ctrl+K for itself.
  useShortcut('mod+k', () => {
    onQueryChange?.('')
    onOpenChange([])
  })
  const run = (item: CommandPaletteItem) => {
    if (!item.keepOpen) onOpenChange(null)
    item.onSelect?.()
  }

  return (
    <Dialog open={open !== null} onOpenChange={(next) => onOpenChange(next ? [] : null)}>
      <DialogContent
        container={document.body}
        finalFocus={finalFocus && (() => finalFocus() ?? undefined)}
        className={cn(
          raisedSurface,
          'fixed inset-x-0 top-24 mx-auto flex h-fit max-h-[calc(100dvh-7rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl p-0 transition-[opacity,scale] duration-150 ease-out backdrop:bg-overlay data-ending-style:opacity-0 motion-safe:data-ending-style:scale-99',
        )}
      >
        <DialogTitle className="sr-only">{page?.title ?? 'Command palette'}</DialogTitle>
        <Command
          value={highlighted}
          // Opening a step also reports its first row, which would win over what's chosen now.
          onValueChange={(value, { reason }) => reason !== 'item-press' && setHighlighted(value)}
          query={query}
          onQueryChange={setQuery}
          pages={shown}
          onPagesChange={(next) => onOpenChange(next.length < entry ? null : next)}
          filter={filter}
          onKeyDownCapture={(event) => {
            // The page's own Ctrl+K waits under the dialog, so the second press closes it here.
            if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              onOpenChange(null)
            }
            if (query || event.metaKey || event.ctrlKey || event.altKey) return
            const item = listed.flatMap((group) => group.items).find((one) => one.digit === event.key)
            if (!item) return
            event.preventDefault()
            event.stopPropagation()
            run(item)
          }}
          className="flex min-h-0 flex-col"
        >
          {context && <div className="flex min-w-0 px-4 pt-3 text-sm text-fg-muted">{context}</div>}
          <div className="flex h-12 shrink-0 items-center gap-3 px-4">
            <MagnifyingGlassIcon aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
            <CommandInput
              aria-label={page?.title ?? 'Search commands'}
              placeholder={page ? `${page.title}…` : 'Type a command or search…'}
              className="min-w-0 flex-1 bg-transparent text-touch outline-none sm:text-lg placeholder:text-fg-muted"
            />
          </div>
          <CommandEmpty className="px-4 pt-2 pb-6 text-center text-fg-muted not-data-empty:hidden">{page?.emptyText ?? 'No results'}</CommandEmpty>
          <CommandList className="max-h-96 min-h-0 overflow-y-auto overscroll-contain px-2 pb-2">
            <CommandPage key={name} value={name}>
              {[...listed, ...found].map((group) => (
                <CommandGroup key={group.label}>
                  <CommandGroupLabel
                    className={cn('px-2 pt-3 pb-1.5 text-sm text-fg-muted', page && listed.length + found.length === 1 && 'sr-only')}
                  >
                    {group.label}
                  </CommandGroupLabel>
                  {group.items.map((item) => (
                    <CommandItem
                      key={item.value}
                      value={item.value}
                      label={item.prefix ? `${item.prefix} ${item.label}` : item.label}
                      keywords={item.keywords}
                      page={item.page}
                      onSelect={item.page ? undefined : () => run(item)}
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
                      {item.checked && (
                        <>
                          <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
                          <span className="sr-only">, chosen now</span>
                        </>
                      )}
                      {item.digit && <Kbd aria-hidden="true">{item.digit}</Kbd>}
                      {item.keys && (
                        <span className="ml-auto flex gap-1">
                          {item.keys.map((key, index) => (
                            <Kbd key={`${key}-${index}`}>{key}</Kbd>
                          ))}
                        </span>
                      )}
                      {item.page && !item.keys && <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-fg-subtle" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandPage>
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
              {query ? 'Clear' : shown.length > entry ? 'Back' : 'Close'}
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
