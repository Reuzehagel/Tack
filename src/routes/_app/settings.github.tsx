import { ArrowPathIcon, EllipsisHorizontalIcon, LinkSlashIcon } from '@heroicons/react/16/solid'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useId, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { type GitHubStatus, bringInPullRequests, createGitHubApp, disconnectGitHub, getGitHub, setAutoStatus, syncGitHub } from '@/data/github'
import Button from '@/design-system/components/button'
import Combobox from '@/design-system/components/combobox'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/design-system/components/menu'
import Switch from '@/design-system/components/switch'
import { toast } from '@/design-system/components/toast'
import { Row, Section, SettingsBody, forAdmins, useSubmit } from './-settings-parts'

// GitHub sends the browser back here after making or installing the app, with `error` when something went wrong.
export const Route = createFileRoute('/_app/settings/github')({
  validateSearch: (search: Record<string, unknown>): { error?: string } => (typeof search.error === 'string' ? { error: search.error } : {}),
  component: forAdmins('GitHub', 'change the GitHub link', GitHub),
})

function GitHub() {
  const { error: returned } = Route.useSearch()
  const navigate = useNavigate()
  const [status, setStatus] = useState<GitHubStatus>()
  const [loadError, setLoadError] = useState<string>()
  const [disconnecting, setDisconnecting] = useState(false)

  const load = () => getGitHub().then(setStatus, (failure: Error) => setLoadError(failure.message))
  useEffect(() => {
    load()
  }, [])
  useEffect(() => {
    if (!returned) return
    toast('Couldn’t finish connecting GitHub', { description: returned })
    navigate({ to: '/settings/github', search: {}, replace: true })
  }, [returned, navigate])

  const sync = () =>
    syncGitHub().then(
      (next) => {
        setStatus(next)
        toast('Repositories refreshed')
      },
      (failure: Error) => toast('Couldn’t refresh from GitHub', { description: failure.message }),
    )

  return (
    <>
      <PageHeader title="GitHub" />
      <SettingsBody>
        {!status ? (
          loadError && <Section onSubmit={(event) => event.preventDefault()} error={loadError} rows={[]} />
        ) : !status.app ? (
          <Connect />
        ) : (
          <>
            <Section
              title="App"
              description="Tack’s own GitHub App, which reads pull requests, their reviews and checks, and commits. It writes only to squash-merge a pull request from its issue."
              onSubmit={(event) => event.preventDefault()}
              rows={[
                <Row
                  key="app"
                  label={
                    <a href={status.app.htmlUrl} target="_blank" rel="noreferrer" className="hover:underline">
                      {status.app.slug}
                    </a>
                  }
                  hint={`Made by ${status.app.owner}`}
                >
                  <Button render={<a href={status.app.installUrl} />}>{status.installations.length ? 'Choose repositories' : 'Install'}</Button>
                  <Menu>
                    <MenuTrigger render={<Button type="button" variant="ghost" aria-label="App actions" />}>
                      <EllipsisHorizontalIcon aria-hidden="true" />
                    </MenuTrigger>
                    <MenuContent align="end">
                      <MenuItem onSelect={sync}>
                        <ArrowPathIcon aria-hidden="true" />
                        Refresh repositories
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem onSelect={() => setDisconnecting(true)}>
                        <LinkSlashIcon aria-hidden="true" />
                        Disconnect…
                      </MenuItem>
                    </MenuContent>
                  </Menu>
                </Row>,
                <Row
                  key="auto"
                  label="Move issues with their pull requests"
                  hint="A draft moves the issues it mentions to In Progress, one ready for review to In Review, and a merge to Done. An issue never moves back."
                >
                  <Switch
                    aria-label="Move issues with their pull requests"
                    checked={status.app.autoStatus}
                    onCheckedChange={(on) =>
                      setAutoStatus(on).then(setStatus, (failure: Error) => toast('Couldn’t change the setting', { description: failure.message }))
                    }
                  />
                </Row>,
              ]}
            />
            <Repositories status={status} />
          </>
        )}
      </SettingsBody>

      <Dialog open={disconnecting} onOpenChange={setDisconnecting}>
        <DialogContent size="sm" className="flex flex-col gap-4">
          <DialogTitle>Disconnect GitHub?</DialogTitle>
          <DialogDescription>
            Tack forgets its app and stops hearing about pull requests. Those already on issues stay. The app stays on GitHub until you delete it
            there.
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <DialogClose
              render={<Button variant="danger" />}
              onClick={() => disconnectGitHub().then(load, (failure: Error) => toast('Couldn’t disconnect GitHub', { description: failure.message }))}
            >
              Disconnect
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

// Before there's an app: GitHub's new-app page makes it from Tack's manifest, under an organization or your account.
function Connect() {
  const ids = useId()
  const [organization, setOrganization] = useState('')
  const { error, pending, submit } = useSubmit(() => createGitHubApp(organization.trim()))
  return (
    <Section
      title="Connect GitHub"
      description="Tack makes its own GitHub App on GitHub, which you then install on the accounts and repositories to link. It reads pull requests, their reviews and checks, and commits, and squash-merges a pull request from its issue."
      onSubmit={submit}
      error={error}
      action={
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? 'Opening GitHub…' : 'Create GitHub App'}
        </Button>
      }
      rows={[
        <Row key="owner" label="Organization" hint="Leave it empty to make the app under your own account." field={`${ids}-organization`}>
          <Input
            id={`${ids}-organization`}
            placeholder="utilo"
            value={organization}
            onValueChange={setOrganization}
            autoComplete="off"
            className="min-w-0 flex-1"
          />
        </Row>,
      ]}
    />
  )
}

// Bring in past pull requests: pick a repository the app can read, and its 100 most recently updated pull requests reach the issues
// they mention, as they would have had the app been there all along, without moving any issue.
function Repositories({ status }: { status: GitHubStatus }) {
  const [repoId, setRepoId] = useState<string>()
  const [pending, setPending] = useState(false)
  // Counts the runs, to empty the picker after each one.
  const [runs, setRuns] = useState(0)
  const accounts = status.installations.map((one) => one.account).join(', ')
  const repo = status.repos.find((one) => String(one.id) === repoId)

  const bringIn = async () => {
    if (!repo) return
    setPending(true)
    try {
      const { count } = await bringInPullRequests(repo.id)
      toast(
        count
          ? `Brought in ${count === 1 ? '1 pull request' : `${count} pull requests`} from ${repo.fullName}`
          : `${repo.fullName} has no pull requests`,
      )
      setRepoId(undefined)
      setRuns((n) => n + 1)
    } catch (failure) {
      toast('Couldn’t bring in the pull requests', { description: (failure as Error).message })
    } finally {
      setPending(false)
    }
  }

  return (
    <Section
      title="Repositories"
      description={
        accounts
          ? `Installed on ${accounts}. New pull requests from every repository the app can read show in Reviews and on the issues they mention.`
          : 'Install the app on an account or organization, and choose its repositories.'
      }
      onSubmit={(event) => {
        event.preventDefault()
        bringIn()
      }}
      rows={
        status.repos.length
          ? [
              <Row
                key="past"
                wide
                label="Bring in past pull requests"
                hint="Reads a repository’s 100 latest pull requests onto the issues they mention."
              >
                <Combobox
                  key={runs}
                  label="Repository"
                  placeholder="Find a repository"
                  emptyText="No repository matches"
                  items={status.repos.map((one) => ({ value: String(one.id), label: one.fullName, detail: one.private ? 'Private' : undefined }))}
                  onValueChange={setRepoId}
                  disabled={pending}
                  className="min-w-0 flex-1"
                />
                <Button type="submit" disabled={!repo || pending}>
                  {pending ? 'Bringing in…' : 'Bring in'}
                </Button>
              </Row>,
            ]
          : []
      }
    />
  )
}
