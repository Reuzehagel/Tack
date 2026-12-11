import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { issueKey, useIssues } from '@/data/issues'
import StatusIcon from './status-icon'

// The issues that link a document, shown on the document's page. Nothing when none do.
export default function LinkedIssues({ documentId }: { documentId: number }) {
  const issues = useIssues().filter((issue) => issue.documents.includes(documentId))
  const heading = useId()
  if (issues.length === 0) return null

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-1.5">
      <h2 id={heading} className="text-sm text-fg-muted">
        Linked issues
      </h2>
      <ul className="-mx-2 flex flex-col">
        {issues.map((issue) => (
          <li key={issue.number}>
            <Link
              to="/issues/$number"
              params={{ number: String(issue.number) }}
              className="flex h-8 min-w-0 items-center gap-2 rounded-lg px-2 text-base text-fg transition-colors duration-100 ease-out hover:bg-hover"
            >
              <StatusIcon status={issue.status} />
              <span className="shrink-0 text-sm text-fg-muted tabular-nums">{issueKey(issue)}</span>
              <span className="truncate">{issue.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
