import { useEffect, useState } from 'react'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/design-system/components/popover'
import type { Document } from '@/data/documents'
import { usePeople } from '@/data/issues'
import { timeAgo } from '@/design-system/time-ago'
import { editorOf } from './document-view'

const fullDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// Re-renders every 30 seconds, so "2m ago" keeps counting while the page is open.
function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

// "Updated 2m ago" under a document's title; it opens who created the document and who edited it last.
export default function DocumentMeta({ document }: { document: Document }) {
  const now = useNow()
  const people = usePeople()
  const personOf = (id: string) => people.find((person) => person.id === id) ?? { name: 'Someone', avatarUrl: null, agent: false }
  const owner = personOf(document.authorId)
  const editor = personOf(editorOf(document))

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="sm" className="-ml-2" />}>
        <Avatar name={editor.name} src={editor.avatarUrl} agent={editor.agent} size="sm" />
        <span>
          Updated <time dateTime={document.updatedAt}>{timeAgo(document.updatedAt, now)}</time>
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto">
        <PopoverTitle className="sr-only">Document details</PopoverTitle>
        <dl className="grid grid-cols-[auto_auto_auto] items-center gap-x-4 gap-y-2.5 text-base">
          <dt className="text-fg-muted">Created by</dt>
          <dd className="col-span-2 flex items-center gap-2">
            <Avatar name={owner.name} src={owner.avatarUrl} agent={owner.agent} size="sm" />
            {owner.name}
          </dd>
          <dt className="text-fg-muted">Last edited by</dt>
          <dd className="flex items-center gap-2">
            <Avatar name={editor.name} src={editor.avatarUrl} agent={editor.agent} size="sm" />
            {editor.name}
          </dd>
          <dd className="text-fg-muted tabular-nums">
            <time dateTime={document.updatedAt}>{fullDate.format(new Date(document.updatedAt))}</time>
          </dd>
        </dl>
      </PopoverContent>
    </Popover>
  )
}
