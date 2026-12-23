import { useId } from 'react'
import type { Issue } from '@/data/issues'
import { DueDay } from './due-date'
import IssueLink from './issue-link'
import { upcoming } from './upcoming'

// The open issues due soon, above a list of them: Today, Tomorrow and This week side by side, stacked on a phone.
// Nothing when none are.
export default function UpcomingList({ issues }: { issues: Issue[] }) {
  const heading = useId()
  const groups = upcoming(issues)
  if (groups.length === 0) return null

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-1 p-2 pb-1">
      <h2 id={heading} className="px-2 py-1 text-sm font-medium text-fg-muted">
        Upcoming deadlines
      </h2>
      <div className="flex flex-col gap-3 md:flex-row">
        {groups.map((group) => (
          <section key={group.id} aria-labelledby={`${heading}-${group.id}`} className="flex min-w-0 flex-1 flex-col">
            <h3 id={`${heading}-${group.id}`} className="flex items-center gap-2 px-2 py-1 text-sm font-medium text-fg">
              {group.label}
              <span className="font-normal text-fg-muted tabular-nums">{group.issues.length}</span>
            </h3>
            <ul className="flex flex-col gap-0.5">
              {group.issues.map((issue) => (
                <li key={issue.number}>
                  <IssueLink issue={issue}>{group.id === 'week' && issue.dueDate && <DueDay day={issue.dueDate} />}</IssueLink>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  )
}
