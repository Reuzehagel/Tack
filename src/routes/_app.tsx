import { Outlet, createFileRoute, redirect, useMatch, useRouter, useRouterState } from '@tanstack/react-router'
import { useIssueByKey, useProjectByKey } from '@/data/issues'
import { useLiveIssues } from '@/data/live'
import { backTo, hasSession, withoutForgedError } from '@/data/session'
import { useCallback, useEffect, useState } from 'react'
import Button from '@/design-system/components/button'
import { CommandPaletteButton } from '@/design-system/components/command-palette'
import Card from '@/design-system/components/card'
import { Dialog, DialogContent, DialogTitle } from '@/design-system/components/dialog'
import { focusNewPage, focusPage } from '@/design-system/page-focus'
import { NewIssueContext, type NewIssueDefaults } from '@/components/issues/new-issue'
import NewIssueDialog from '@/components/issues/new-issue-dialog'
import { CommandsContext, type IssuePage, focusAfter, issuesAtHand } from '@/components/issues/issue-keys'
import { OpenNavContext } from '@/components/issues/open-nav'
import AppSidebar from '@/components/shell/app-sidebar'
import SettingsNav, { type AppPage } from '@/components/shell/settings-nav'
import { SessionError } from './-auth-card'
import Commands from './_app/-commands'
import { lowercaseKey } from './_app/-key-params'

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    // Where the emails sent before your settings became pages point.
    if ('preferences' in location.search) throw redirect({ to: '/settings/preferences', replace: true })
    if (!(await hasSession())) throw redirect({ to: '/login', search: backTo(location.href) })
    const href = lowercaseKey(withoutForgedError(location.href) ?? location.href)
    if (href !== location.href) throw redirect({ href, replace: true })
  },
  errorComponent: SessionError,
  component: AppLayout,
})

// The project and the issue of the page shown.
function useAtHand() {
  const projectKey = useMatch({ from: '/_app/projects/$key', shouldThrow: false })?.params.key
  const issuePage = useMatch({ from: '/_app/issues/$key', shouldThrow: false })
  const inboxIssue = useMatch({ from: '/_app/inbox/$key', shouldThrow: false })
  const project = useProjectByKey(projectKey ?? '')
  const issue = useIssueByKey((issuePage ?? inboxIssue)?.params.key ?? '')
  return { projectId: project?.id ?? issue?.projectId, openIssue: issue?.number }
}

// The last app page outside settings, where settings' "Back to app" goes.
let lastAppPage: AppPage = { path: '/issues', search: {} }

// Moves focus to each new page as it shows, and returns the page's name to announce when focus had a reason to stay.
function usePageFocus() {
  const router = useRouter()
  const [announcement, setAnnouncement] = useState('')
  useEffect(
    () =>
      router.subscribe('onRendered', ({ fromLocation, pathChanged }) => {
        // A frame later, once the page has named itself and placed any focus of its own.
        if (fromLocation && pathChanged) requestAnimationFrame(() => setAnnouncement(focusNewPage()))
      }),
    [router],
  )
  return announcement
}

function AppLayout() {
  const { pathname, search: pageSearch } = useRouterState({ select: (state) => state.location })
  const inSettings = pathname.startsWith('/settings')
  useEffect(() => {
    if (!inSettings) lastAppPage = { path: pathname, search: pageSearch }
  }, [inSettings, pathname, pageSearch])
  const announcement = usePageFocus()
  // The key remounts the dialog on each open, so its draft starts from that open's defaults.
  const [dialog, setDialog] = useState({ open: false, key: 0, defaults: {} as NewIssueDefaults })
  const { projectId, openIssue } = useAtHand()
  // A new issue goes in the project of the page it's made from, unless the caller says otherwise.
  const openNewIssue = (defaults: NewIssueDefaults = {}) =>
    setDialog((current) => ({ open: true, key: current.key + 1, defaults: { projectId, ...defaults } }))
  // Below md the sidebar lives in a dialog behind the page header's menu button, so the page keeps the full width.
  const [navOpen, setNavOpen] = useState(false)
  const openNav = useCallback(() => setNavOpen(true), [])
  useLiveIssues()
  const [commands, setCommands] = useState<{ open: string[] | null; numbers: number[]; finalFocus?: () => HTMLElement | null }>({
    open: null,
    numbers: [],
  })
  const [shortcuts, setShortcuts] = useState(false)
  const showShortcuts = () => {
    setNavOpen(false)
    setShortcuts(true)
  }
  // Closing the navigation dialog first, which holds its button on a phone; closed already, that does nothing.
  const openCommands = useCallback(
    (page?: IssuePage, numbers?: number[]) => {
      const at = numbers ?? issuesAtHand(openIssue)
      setNavOpen(false)
      setCommands({ open: page ? [page] : [], numbers: at, finalFocus: focusAfter() })
    },
    [openIssue],
  )
  const button = <CommandPaletteButton onClick={() => openCommands()} className="w-full" />

  return (
    <NewIssueContext.Provider value={openNewIssue}>
      {/* Only the panels scroll: anything sticking out of them is cut off rather than scrolling the whole page. */}
      <div className="relative flex h-dvh overflow-clip">
        <Button onClick={focusPage} className="absolute top-2 left-2 z-50 not-focus:sr-only">
          Skip to content
        </Button>
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
        {inSettings ? (
          <SettingsNav back={lastAppPage} className="hidden md:flex">
            {button}
          </SettingsNav>
        ) : (
          <AppSidebar onNewIssue={() => openNewIssue()} onShowShortcuts={showShortcuts} className="hidden md:flex">
            {button}
          </AppSidebar>
        )}
        <Card variant="panel" padding="none" className="my-2 mr-2 ml-2 flex min-w-0 flex-1 flex-col md:ml-0">
          <main className="flex min-h-0 flex-1 flex-col">
            <OpenNavContext value={openNav}>
              <CommandsContext value={openCommands}>
                <Outlet />
              </CommandsContext>
            </OpenNavContext>
          </main>
        </Card>
        <Dialog open={navOpen} onOpenChange={setNavOpen}>
          <DialogContent size="sm" className="mx-4 w-auto">
            <DialogTitle className="sr-only">Navigation</DialogTitle>
            {/* Following a link inside closes the dialog, so the new page isn't left behind it. */}
            <div onClickCapture={(event) => (event.target as Element).closest('a') && setNavOpen(false)}>
              {inSettings ? (
                <SettingsNav back={lastAppPage} className="w-full overflow-visible p-0">
                  {button}
                </SettingsNav>
              ) : (
                <AppSidebar
                  onNewIssue={() => {
                    setNavOpen(false)
                    openNewIssue()
                  }}
                  onShowShortcuts={showShortcuts}
                  className="w-full overflow-visible p-0"
                >
                  {button}
                </AppSidebar>
              )}
            </div>
          </DialogContent>
        </Dialog>
        <Commands
          open={commands.open}
          numbers={commands.numbers}
          finalFocus={commands.finalFocus}
          openIssue={openIssue}
          projectId={projectId}
          onOpen={openCommands}
          onOpenChange={(open) => setCommands((current) => ({ ...current, open }))}
          shortcutsOpen={shortcuts}
          onShortcutsOpenChange={setShortcuts}
        />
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
