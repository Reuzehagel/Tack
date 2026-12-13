import { PlusIcon } from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { LabelDialog, LabelMenu } from '@/components/issues/label-list'
import { useLabelColor } from '@/components/issues/options'
import PageHeader from '@/components/issues/page-header'
import { useIssues, useIssuesStatus, useLabels } from '@/data/issues'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import { holds } from '@/design-system/search-text'
import { SettingsTable, tableCell, tableRow } from './-settings-parts'
import EmptyState from '@/design-system/components/empty-state'

export const Route = createFileRoute('/_app/settings/labels')({ component: Labels })

const columns = [
  { label: 'Name' },
  { label: 'Projects', className: 'w-24 max-sm:hidden' },
  { label: 'Issues', className: 'w-20' },
  { label: 'Actions', className: 'w-12', hidden: true },
]

function Labels() {
  const labels = useLabels()
  const issues = useIssues()
  const status = useIssuesStatus()
  const labelColor = useLabelColor()
  const [creating, setCreating] = useState(false)
  const [filter, setFilter] = useState('')
  const shown = labels.filter((label) => filter.trim() === '' || holds(label.name, filter))
  const tagged = (name: string) => issues.filter((issue) => issue.labels.includes(name))

  return (
    <>
      <PageHeader title="Labels">
        <Button size="sm" variant="ghost" onClick={() => setCreating(true)}>
          <PlusIcon aria-hidden="true" />
          <span>New label</span>
        </Button>
      </PageHeader>
      {status === 'error' && <EmptyState>Couldn’t load labels. Reload to try again.</EmptyState>}
      {status === 'ready' && labels.length === 0 && <EmptyState>No labels yet. Labels sort issues across projects, like Bug or Design.</EmptyState>}
      {labels.length > 0 && (
        <SettingsTable caption="Labels" columns={columns} filter={filter} onFilterChange={setFilter} filterLabel="Filter by name">
          {shown.map((label) => {
            const uses = tagged(label.name)
            return (
              <tr key={label.name} className={tableRow}>
                <td className={tableCell}>
                  <div className="flex min-w-0 items-center gap-3">
                    <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-full', labelColor(label.name))} />
                    <span className="truncate font-medium">{label.name}</span>
                  </div>
                </td>
                <td className={cn(tableCell, 'text-fg-muted tabular-nums max-sm:hidden')}>
                  {new Set(uses.map((issue) => issue.projectId)).size || ''}
                </td>
                <td className={cn(tableCell, 'text-fg-muted tabular-nums')}>{uses.length || ''}</td>
                <td className={cn(tableCell, 'text-right')}>
                  <LabelMenu label={label} uses={uses.length} />
                </td>
              </tr>
            )
          })}
          {shown.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-12 text-center text-fg-muted">
                No label matches “{filter}”.
              </td>
            </tr>
          )}
        </SettingsTable>
      )}
      <LabelDialog open={creating} onOpenChange={setCreating} />
    </>
  )
}
