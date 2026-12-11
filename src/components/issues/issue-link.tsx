import { Link } from '@tanstack/react-router'
import { type Issue, issueKey } from '@/data/issues'
import StatusIcon from './status-icon'

// One issue in a short list on a page, like its sub-issues: its status, key and title, opening the issue.
export default function IssueLink({ issue }: { issue: Issue }) {
  return (
    <Link
      to="/issues/$number"
      params={{ number: String(issue.number) }}
      className="flex h-8 min-w-0 items-center gap-2 rounded-lg px-2 text-base text-fg transition-colors duration-100 ease-out hover:bg-hover"
    >
      <StatusIcon status={issue.status} />
      <span className="shrink-0 text-sm text-fg-muted tabular-nums">{issueKey(issue)}</span>
      <span className="truncate">{issue.title}</span>
    </Link>
  )
}
