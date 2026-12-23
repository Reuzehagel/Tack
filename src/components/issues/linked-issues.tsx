import { useId } from 'react'
import { useIssues } from '@/data/issues'
import IssueLink from './issue-link'

// The issues that link a document, shown on the document's page. Nothing when none do.
export default function LinkedIssues({ documentId }: { documentId: number }) {
  const issues = useIssues().filter((issue) => issue.documents.includes(documentId))
  const heading = useId()
  if (issues.length === 0) return null

  return (
    <section aria-labelledby={heading} className="flex max-w-full flex-col gap-1.5">
      <h2 id={heading} className="text-sm text-fg-muted">
        Linked issues
      </h2>
      <ul className="-mx-2 flex flex-col">
        {issues.map((issue) => (
          <li key={issue.number}>
            <IssueLink issue={issue} />
          </li>
        ))}
      </ul>
    </section>
  )
}
