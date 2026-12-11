import { useState } from 'react'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import Input from '@/design-system/components/input'
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from '@/design-system/components/popover'
import { type Document, type DocumentFields, updateDocument } from '@/data/documents'
import DocumentIcon from './document-icon'
import { documentColors, documentIcons } from './document-icons'

const labelOf = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replaceAll('-', ' ')

// The document's icon above its title; pressing it picks another icon and a color.
export default function DocumentIconPicker({ document }: { document: Document }) {
  const [query, setQuery] = useState('')
  const set = (patch: Partial<DocumentFields>) => updateDocument(document.id, patch)
  const matches = Object.entries(documentIcons).filter(([name]) => name.includes(query.trim().toLowerCase().replaceAll(' ', '-')))
  const current = document.icon && documentIcons[document.icon] ? document.icon : 'document'

  return (
    <Popover onOpenChange={(open) => open || setQuery('')}>
      <PopoverTrigger render={<Button variant="ghost" size="lg" aria-label="Change icon" className="-ml-2" />}>
        <DocumentIcon document={document} />
      </PopoverTrigger>
      <PopoverContent align="start" initialFocus="[aria-label='Search icons']" className="flex w-80 flex-col gap-3">
        <PopoverTitle className="sr-only">Icon</PopoverTitle>
        <div role="group" aria-label="Color" className="flex gap-1">
          {documentColors.map((color) => (
            <Button
              key={color.label}
              variant="ghost"
              aria-label={color.label}
              aria-pressed={document.color === color.value}
              onClick={() => set({ color: color.value })}
            >
              <span aria-hidden="true" className={cn('size-3.5 rounded-full bg-current', color.className)} />
            </Button>
          ))}
        </div>
        <Input
          aria-label="Search icons"
          placeholder="Search icons…"
          value={query}
          onValueChange={setQuery}
          className="w-full"
        />
        {matches.length === 0 ? (
          <p className="py-4 text-center text-fg-muted">No icons match.</p>
        ) : (
          <div role="group" aria-label="Icons" className="grid grid-cols-8 gap-1">
            {matches.map(([name]) => (
              <PopoverClose
                key={name}
                render={<Button variant="ghost" aria-label={labelOf(name)} aria-pressed={current === name} />}
                onClick={() => set({ icon: name === 'document' ? null : name })}
              >
                <DocumentIcon document={{ icon: name, color: document.color }} />
              </PopoverClose>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
