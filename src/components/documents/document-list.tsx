import { Link } from '@tanstack/react-router'
import Avatar from '@/design-system/components/avatar'
import type { Document } from '@/data/documents'
import { usePeople } from '@/data/issues'
import DocumentIcon from './document-icon'
import { editorOf } from './document-view'

const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })

// The documents in the order given, each row opening its document: who saved it last and when, or when it was made
// under `date="created"` (the page's Created ordering). detail: the words a search matched in its text.
export default function DocumentList({ rows, date = 'updated' }: { rows: { document: Document; detail?: string }[]; date?: 'updated' | 'created' }) {
  const people = usePeople()

  return (
    <ul className="flex flex-col gap-0.5 p-2">
      {rows.map(({ document, detail }) => {
        const editor = people.find((person) => person.id === editorOf(document))
        const at = date === 'created' ? document.createdAt : document.updatedAt
        return (
          <li key={document.id}>
            <Link
              to="/documents/$id"
              params={{ id: String(document.id) }}
              className="relative flex h-10 items-center gap-2 rounded-md px-2 text-base text-fg transition-colors duration-100 ease-out before:absolute before:inset-x-0 before:-inset-y-px hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <DocumentIcon document={document} className="size-4" />
              <span className="min-w-0 flex-1 truncate">
                {document.title}
                {detail && <span className="ml-2 text-fg-muted">{detail}</span>}
              </span>
              {editor && <Avatar name={editor.name} src={editor.avatarUrl} agent={editor.agent} size="sm" />}
              <time dateTime={at} className="w-12 shrink-0 text-right text-sm text-fg-muted">
                {shortDate.format(new Date(at))}
              </time>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
