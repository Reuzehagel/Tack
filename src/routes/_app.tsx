import { Outlet, createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { hasSession } from '@/data/session'
import { useState } from 'react'
import Card from '@/design-system/components/card'
import { useKeySequences, useShortcut } from '@/design-system/shortcuts'
import { NewIssueContext, type NewIssueDefaults } from '@/components/issues/new-issue'
import NewIssueDialog from '@/components/issues/new-issue-dialog'
import AppSidebar from '@/components/shell/app-sidebar'

export const Route = createFileRoute('/_app')({
  beforeLoad: async () => {
    if (!(await hasSession())) throw redirect({ to: '/login' })
  },
  component: AppLayout,
})

function AppLayout() {
  const navigate = useNavigate()
  // The key remounts the dialog on each open, so its draft starts from that open's defaults.
  const [dialog, setDialog] = useState({ open: false, key: 0, defaults: {} as NewIssueDefaults })
  const openNewIssue = (defaults: NewIssueDefaults = {}) =>
    setDialog((current) => ({ open: true, key: current.key + 1, defaults }))

  useShortcut('c', () => openNewIssue(), { description: 'Create issue' })
  useKeySequences({
    'g i': () => navigate({ to: '/issues' }),
    'g m': () => navigate({ to: '/my-issues' }),
    'g d': () => navigate({ to: '/design-system' }),
  })

  return (
    <NewIssueContext.Provider value={openNewIssue}>
      <div className="flex h-dvh">
        <AppSidebar onNewIssue={() => openNewIssue()} />
        <Card variant="panel" padding="none" className="my-2 mr-2 flex min-w-0 flex-1 flex-col">
          <Outlet />
        </Card>
        <NewIssueDialog
          key={dialog.key}
          defaults={dialog.defaults}
          open={dialog.open}
          onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
        />
      </div>
    </NewIssueContext.Provider>
  )
}
