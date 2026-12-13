import { PlusIcon } from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import LabelList, { LabelDialog } from '@/components/issues/label-list'
import PageHeader from '@/components/issues/page-header'
import { useIssuesStatus, useLabels } from '@/data/issues'
import Button from '@/design-system/components/button'

export const Route = createFileRoute('/_app/settings/labels')({ component: Labels })

function Labels() {
  const labels = useLabels()
  const status = useIssuesStatus()
  const [creating, setCreating] = useState(false)

  return (
    <>
      <PageHeader title="Labels">
        <Button size="sm" variant="ghost" onClick={() => setCreating(true)}>
          <PlusIcon aria-hidden="true" />
          <span>New label</span>
        </Button>
      </PageHeader>
      <div className="mx-auto min-h-0 w-full max-w-2xl flex-1 overflow-y-auto">
        {status === 'error' && <p className="px-4 py-12 text-center text-pretty text-fg-muted">Couldn’t load labels. Reload to try again.</p>}
        {status === 'ready' && labels.length === 0 && (
          <p className="px-4 py-12 text-center text-pretty text-fg-muted">No labels yet. Labels sort issues across projects, like Bug or Design.</p>
        )}
        {labels.length > 0 && <LabelList labels={labels} />}
      </div>
      <LabelDialog open={creating} onOpenChange={setCreating} />
    </>
  )
}
