import { DocumentTextIcon, PlusIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { MultiCombobox } from '@/design-system/components/combobox'
import { useDocuments } from '@/data/documents'
import DocumentIcon from './document-icon'

// The documents linked to something, like an issue: each opens the document, and the picker links or unlinks them.
export default function LinkedDocuments({ ids, onChange }: { ids: number[]; onChange: (ids: number[]) => void }) {
  const documents = useDocuments()
  const linked = documents.filter((document) => ids.includes(document.id))
  const heading = useId()
  // The list opens beside this block, whose top stays put while links come and go.
  const [block, setBlock] = useState<HTMLDivElement | null>(null)

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-1.5">
      <h2 id={heading} className="text-sm text-fg-muted">
        Documents
      </h2>
      <div ref={setBlock} className="-mx-2 flex flex-col items-start">
        {linked.map((document) => (
          <Link
            key={document.id}
            to="/documents/$id"
            params={{ id: String(document.id) }}
            className="flex h-7 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-base text-fg transition-colors duration-100 ease-out hover:bg-hover"
          >
            <DocumentIcon document={document} className="size-4" />
            <span className="truncate">{document.title}</span>
          </Link>
        ))}
        <MultiCombobox
          label="Documents"
          triggerLabel="Link documents"
          variant={linked.length ? 'icon' : 'ghost'}
          anchor={block}
          items={documents.map((document) => ({
            value: String(document.id),
            label: document.title,
            icon: <DocumentIcon document={document} />,
          }))}
          value={ids.map(String)}
          onValueChange={(values) => onChange(values.map(Number))}
          emptyText="No documents match"
          className={linked.length ? 'ml-1' : undefined}
        >
          {linked.length ? (
            <PlusIcon aria-hidden="true" />
          ) : (
            <>
              <DocumentTextIcon aria-hidden="true" />
              <span className="text-fg-muted">Link document</span>
            </>
          )}
        </MultiCombobox>
      </div>
    </section>
  )
}
