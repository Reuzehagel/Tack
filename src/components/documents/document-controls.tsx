import { AdjustmentsHorizontalIcon, FunnelIcon, LinkIcon, UserCircleIcon } from '@heroicons/react/16/solid'
import type { ReactNode } from 'react'
import type { Document } from '@/data/documents'
import { usePeople } from '@/data/issues'
import Avatar from '@/design-system/components/avatar'
import Badge from '@/design-system/components/badge'
import Button from '@/design-system/components/button'
import Input from '@/design-system/components/input'
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/design-system/components/menu'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/design-system/components/popover'
import Select from '@/design-system/components/select'
import { type FilterField, type Ordering, countBy, editorOf, filterCount, setDocumentView, useDocumentView } from './document-view'

const orderingOptions: { value: Ordering; label: string }[] = [
  { value: 'updated', label: 'Last updated' },
  { value: 'created', label: 'Created' },
  { value: 'title', label: 'Title' },
]

type Field = { key: FilterField; label: string; icon: ReactNode; values: { value: string; label: string; icon: ReactNode }[] }

// The Documents page's search box, under its header: titles and text, as you type.
export function DocumentSearch() {
  const { query } = useDocumentView()
  return (
    <div className="shrink-0 border-b border-edge px-4 py-2">
      <Input
        type="search"
        aria-label="Search documents"
        placeholder="Search documents…"
        value={query}
        onChange={(event) => setDocumentView({ query: event.target.value })}
        className="w-full sm:w-80"
      />
    </div>
  )
}

// The header's Filter menu and Display popover, built like the issue list's (src/components/issues/view-controls.tsx).
// documents: every document, before the view; linkedIds: the ones some issue links.
export default function DocumentControls({ documents, linkedIds }: { documents: Document[]; linkedIds: ReadonlySet<number> }) {
  const view = useDocumentView()
  const people = usePeople()
  const count = filterCount(view)
  // shortcut: read as the menu renders, as the issue list's Filter menu does.
  const narrow = window.matchMedia('(width < 40rem)').matches
  const editors = new Set(documents.map(editorOf))
  const fields: Field[] = [
    {
      key: 'editors',
      label: 'Last edited by',
      icon: <UserCircleIcon aria-hidden="true" />,
      values: people
        .filter((person) => editors.has(person.id))
        .map((person) => ({
          value: person.id,
          label: person.name,
          icon: <Avatar name={person.name} src={person.avatarUrl} agent={person.agent} size="sm" className="-mx-0.5" />,
        })),
    },
    {
      key: 'linked',
      label: 'Issues',
      icon: <LinkIcon aria-hidden="true" />,
      values: [
        { value: 'linked', label: 'Linked to an issue', icon: <LinkIcon aria-hidden="true" /> },
        { value: 'unlinked', label: 'Not linked', icon: <LinkIcon aria-hidden="true" /> },
      ],
    },
  ]

  return (
    <>
      <Menu>
        <MenuTrigger render={<Button size="sm" />}>
          <FunnelIcon aria-hidden="true" />
          <span className="max-sm:sr-only">Filter</span>
          {count > 0 && <Badge tone="accent">{count}</Badge>}
        </MenuTrigger>
        <MenuContent align="end" className="w-60">
          {fields.map((field) => {
            const picked = view[field.key] as string[]
            const counts = countBy(documents, view, linkedIds, field.key)
            return (
              <MenuSub key={field.key}>
                <MenuSubTrigger>
                  {field.icon}
                  {field.label}
                  {picked.length > 0 && <span className="text-sm text-fg-muted tabular-nums">{picked.length}</span>}
                </MenuSubTrigger>
                <MenuSubContent className="w-60" {...(narrow && { side: 'bottom', align: 'start' })}>
                  {field.values.map(({ value, label, icon }) => (
                    <MenuCheckboxItem
                      key={value}
                      value={`${field.key}-${value}`}
                      label={label}
                      closeOnSelect={false}
                      checked={picked.includes(value)}
                      onCheckedChange={() =>
                        setDocumentView({ [field.key]: picked.includes(value) ? picked.filter((one) => one !== value) : [...picked, value] })
                      }
                    >
                      {icon}
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                      <span className="pl-3 text-sm text-fg-muted tabular-nums">{counts.get(value) ?? 0}</span>
                    </MenuCheckboxItem>
                  ))}
                </MenuSubContent>
              </MenuSub>
            )
          })}
          {count > 0 && (
            <>
              <MenuSeparator />
              <MenuItem value="clear" onSelect={() => setDocumentView({ editors: [], linked: [] })}>
                Clear filters
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      <Popover>
        <PopoverTrigger render={<Button size="sm" />}>
          <AdjustmentsHorizontalIcon aria-hidden="true" />
          <span className="max-sm:sr-only">Display</span>
        </PopoverTrigger>
        <PopoverContent align="end" className="flex flex-col gap-3">
          <PopoverTitle className="sr-only">Display options</PopoverTitle>
          <div className="flex items-center justify-between gap-3">
            <span className="text-fg-muted">Ordering</span>
            <Select
              label="Ordering"
              items={orderingOptions}
              value={view.ordering}
              onValueChange={(ordering) => setDocumentView({ ordering: ordering as Ordering })}
              className="w-36"
            />
          </div>
        </PopoverContent>
      </Popover>
    </>
  )
}
