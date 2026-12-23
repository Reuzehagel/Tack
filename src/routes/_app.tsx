import { Bars3Icon } from '@heroicons/react/16/solid'
import { Outlet, createFileRoute, redirect, useMatch, useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useIssueByKey, useIssues, useProjectByKey } from '@/data/issues'
import { useLiveIssues } from '@/data/live'
import { backTo, hasSession, withoutForgedError } from '@/data/session'
import { useEffect, useState } from 'react'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import { toast } from '@/design-system/components/toast'
import { Dialog, DialogContent, DialogTitle } from '@/design-system/components/dialog'
import { focusNewPage, focusPage } from '@/design-system/page-focus'
import { useKeySequences, useShortcut } from '@/design-system/shortcuts'
import { NewIssueContext, type NewIssueDefaults } from '@/components/issues/new-issue'
import NewIssueDialog from '@/components/issues/new-issue-dialog'
import { matchDetail, searchIssues } from '@/components/issues/search-issues'
import StatusIcon from '@/components/issues/status-icon'
import AppPalette from '@/components/shell/app-palette'
import AppSidebar from '@/components/shell/app-sidebar'
import { destinations } from '@/components/shell/destinations'
import SettingsNav, { type AppPage } from '@/components/shell/settings-nav'
import { SessionError } from './-auth-card'
import { lowercaseKey } from './_app/-key-params'
import PreferencesDialog from './_app/-preferences-dialog'
import DocumentIcon from '@/components/documents/document-icon'
import { searchDocuments } from '@/components/documents/search-documents'
import { useDocuments } from '@/data/documents'
import { searchComments, useCommentMatches } from '@/data/comment-search'

export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    if (!(await hasSession())) throw redirect({ to: '/login', search: backTo(location.href) })
    const href = lowercaseKey(withoutForgedError(location.href) ?? location.href)
    if (href !== location.href) throw redirect({ href, replace: true })
  },
  errorComponent: SessionError,
  component: AppLayout,
})

function useCurrentProjectId() {
  const projectKey = useMatch({ from: '/_app/projects/$key', shouldThrow: false })?.params.key
  const issuePage = useMatch({ from: '/_app/issues/$key', shouldThrow: false })
  const inboxIssue = useMatch({ from: '/_app/inbox/$key', shouldThrow: false })
  const project = useProjectByKey(projectKey ?? '')
  const issue = useIssueByKey((issuePage ?? inboxIssue)?.params.key ?? '')
  return project?.id ?? issue?.projectId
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
  const navigate = useNavigate()
  const { pathname, search: pageSearch } = useRouterState({ select: (state) => state.location })
  const inSettings = pathname.startsWith('/settings')
  useEffect(() => {
    if (!inSettings) lastAppPage = { path: pathname, search: pageSearch }
  }, [inSettings, pathname, pageSearch])
  const announcement = usePageFocus()
  // The key remounts the dialog on each open, so its draft starts from that open's defaults.
  const [dialog, setDialog] = useState({ open: false, key: 0, defaults: {} as NewIssueDefaults })
  const projectId = useCurrentProjectId()
  // A new issue goes in the project of the page it's made from, unless the caller says otherwise.
  const openNewIssue = (defaults: NewIssueDefaults = {}) =>
    setDialog((current) => ({ open: true, key: current.key + 1, defaults: { projectId, ...defaults } }))
  // Below md the sidebar lives in a dialog behind the menu button, so the page keeps the full width.
  const [navOpen, setNavOpen] = useState(false)
  // GitHub's sign-in sends the browser back with ?preferences=connections (and ?error= when it failed): the dialog
  // opens on that page, and the address loses the parameters.
  const [returnedTo] = useState(() => new URLSearchParams(location.search))
  const [preferences, setPreferences] = useState({ open: returnedTo.has('preferences'), page: returnedTo.get('preferences') ?? 'profile' })
  useEffect(() => {
    if (!returnedTo.has('preferences')) return
    const problem = returnedTo.get('error')
    if (problem) toast('Couldn’t link your GitHub account', { description: problem })
    history.replaceState(history.state, '', location.pathname)
  }, [returnedTo])
  const openPreferences = () => {
    setNavOpen(false)
    setPreferences({ open: true, page: 'profile' })
  }
  useLiveIssues()
  const issues = useIssues()
  const documents = useDocuments()
  const comments = useCommentMatches()
  // Issues by key, title, description or comment, then documents by title or text; an item found in its text says where.
  const search = (query: string) => {
    const issueResults = searchIssues(issues, query, comments).map((issue) => ({
      value: issue.key,
      prefix: issue.key,
      label: issue.title,
      detail: matchDetail(issue, query, comments),
      icon: <StatusIcon status={issue.status} />,
      onSelect: () => navigate({ to: '/issues/$key', params: { key: issue.key } }),
    }))
    const documentResults = searchDocuments(documents, query).map(({ document, detail }) => ({
      value: String(document.id),
      label: document.title,
      detail,
      icon: <DocumentIcon document={document} />,
      onSelect: () => navigate({ to: '/documents/$id', params: { id: String(document.id) } }),
    }))
    return [
      { label: 'Matching issues', items: issueResults },
      { label: 'Matching documents', items: documentResults },
    ].filter((group) => group.items.length > 0)
  }

  useShortcut('c', () => openNewIssue(), { description: 'New issue' })
  useKeySequences(Object.fromEntries(destinations.flatMap(({ key, to }) => (key ? [[`g ${key}`, () => navigate({ to })]] : []))))

  // Closing the navigation dialog first, which holds it on a phone; closed already, that does nothing.
  const palette = (
    <AppPalette
      onNewIssue={() => {
        setNavOpen(false)
        openNewIssue()
      }}
      onOpenPreferences={openPreferences}
      search={search}
      onSearchChange={searchComments}
      projectId={projectId}
      className="w-full"
    />
  )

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
            {palette}
          </SettingsNav>
        ) : (
          <AppSidebar onNewIssue={() => openNewIssue()} onOpenPreferences={openPreferences} className="hidden md:flex">
            {palette}
          </AppSidebar>
        )}
        <Card variant="panel" padding="none" className="my-2 mr-2 ml-2 flex min-w-0 flex-1 flex-col md:ml-0">
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-edge px-2 font-semibold md:hidden">
            <Button variant="ghost" aria-label="Open navigation" onClick={() => setNavOpen(true)}>
              <Bars3Icon aria-hidden="true" />
            </Button>
            Tack
          </div>
          <main className="flex min-h-0 flex-1 flex-col">
            <Outlet />
          </main>
        </Card>
        <Dialog open={navOpen} onOpenChange={setNavOpen}>
          <DialogContent size="sm" className="mx-4 w-auto">
            <DialogTitle className="sr-only">Navigation</DialogTitle>
            {/* Following a link inside closes the dialog, so the new page isn't left behind it. */}
            <div onClickCapture={(event) => (event.target as Element).closest('a') && setNavOpen(false)}>
              {inSettings ? (
                <SettingsNav back={lastAppPage} className="w-full p-0">
                  {palette}
                </SettingsNav>
              ) : (
                <AppSidebar
                  onNewIssue={() => {
                    setNavOpen(false)
                    openNewIssue()
                  }}
                  onOpenPreferences={openPreferences}
                  className="w-full p-0"
                >
                  {palette}
                </AppSidebar>
              )}
            </div>
          </DialogContent>
        </Dialog>
        <NewIssueDialog
          key={dialog.key}
          defaults={dialog.defaults}
          open={dialog.open}
          onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
        />
        <PreferencesDialog
          open={preferences.open}
          page={preferences.page}
          onOpenChange={(open) => setPreferences((current) => ({ ...current, open }))}
        />
      </div>
    </NewIssueContext.Provider>
  )
}
