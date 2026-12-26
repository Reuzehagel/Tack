import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { NearIssue } from '@/data/issues'
import { statusLabels } from './options'
import StatusIcon from './status-icon'

// One issue in a short list on a page, like its sub-issues: its status, key and title, opening the issue. `children` end the row,
// like its due day.
export default function IssueLink({ issue, children }: { issue: NearIssue; children?: ReactNode }) {
  return (
    <Link
      to="/issues/$key"
      params={{ key: issue.key }}
      className="flex h-8 min-w-0 items-center gap-2 rounded-lg px-2 text-base text-fg transition-colors duration-100 ease-out hover:bg-hover"
    >
      <StatusIcon status={issue.status} />
      <span className="sr-only">{statusLabels[issue.status]}</span>
      <span className="shrink-0 text-sm text-fg-muted tabular-nums">{issue.key}</span>
      <span className="truncate">{issue.title}</span>
      {children}
    </Link>
  )
}
