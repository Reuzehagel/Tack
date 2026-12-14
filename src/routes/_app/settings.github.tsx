import { ArrowPathIcon, EllipsisHorizontalIcon, LinkSlashIcon, XMarkIcon } from '@heroicons/react/16/solid'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useId, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { useProjects } from '@/data/issues'
import { type GitHubStatus, type Repo, createGitHubApp, disconnectGitHub, getGitHub, setAutoStatus, setProjectRepos, syncGitHub } from '@/data/github'
import Badge from '@/design-system/components/badge'
import Button from '@/design-system/components/button'
import Combobox from '@/design-system/components/combobox'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/design-system/components/menu'
import Select from '@/design-system/components/select'
import Switch from '@/design-system/components/switch'
import { toast } from '@/design-system/components/toast'
import { Row, Section, SettingsBody, useSubmit } from './-settings-parts'

// GitHub sends the browser back here after making or installing the app, with `error` when something went wrong.
export const Route = createFileRoute('/_app/settings/github')({
  validateSearch: (search: Record<string, unknown>): { error?: string } => (typeof search.error === 'string' ? { error: search.error } : {}),
  component: GitHub,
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
    toast("Couldn't finish connecting GitHub", { description: returned })
    navigate({ to: '/settings/github', search: {}, replace: true })
  }, [returned, navigate])

  const sync = () =>
    syncGitHub().then(
      (next) => {
        setStatus(next)
        toast('Repositories refreshed')
      },
      (failure: Error) => toast("Couldn't refresh from GitHub", { description: failure.message }),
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
              description="Tack’s own GitHub App, which reads pull requests, their reviews and checks, and commits. It never writes to a repository."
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
                      setAutoStatus(on).then(setStatus, (failure: Error) => toast("Couldn't change the setting", { description: failure.message }))
                    }
                  />
                </Row>,
              ]}
            />
            <Repositories status={status} onChange={setStatus} />
          </>
        )}
      </SettingsBody>

      <Dialog open={disconnecting} onOpenChange={setDisconnecting}>
        <DialogContent size="sm" className="flex flex-col gap-4">
          <DialogTitle>Disconnect GitHub?</DialogTitle>
          <DialogDescription>
            Tack forgets its app and which project each repository is linked to, and stops hearing about pull requests. Those already on issues stay.
            The app stays on GitHub until you delete it there.
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <DialogClose
              render={<Button variant="danger" />}
              onClick={() => disconnectGitHub().then(load, (failure: Error) => toast("Couldn't disconnect GitHub", { description: failure.message }))}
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
      description="Tack makes its own GitHub App on GitHub, which you then install on the accounts and repositories to link. It only reads: pull requests, their reviews and checks, and commits."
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

// The repositories linked to a project, each with its project and a way to unlink it, then a search over the rest the
// app can see. A repository picked there goes to the first open project; its row's picker moves it.
function Repositories({ status, onChange }: { status: GitHubStatus; onChange: (status: GitHubStatus) => void }) {
  const projects = useProjects()
  const open = projects.filter((project) => !project.archived)
  const accounts = status.installations.map((one) => one.account).join(', ')
  const linked = status.repos.filter((repo) => repo.projectId !== null)
  const unlinked = status.repos.filter((repo) => repo.projectId === null)
  // Keyed by what's linked, so the search empties after each link.
  const pickerKey = linked.map((repo) => repo.id).join()

  // The API sets a project's whole list, so moving one repository sends its new project's list with it added, or its
  // old project's without it.
  const link = async (repo: Repo, projectId: number | null) => {
    const target = projectId ?? repo.projectId
    if (target === null) return false
    const others = status.repos.filter((one) => one.projectId === target && one.id !== repo.id).map((one) => one.id)
    try {
      const repos = await setProjectRepos(target, projectId === null ? others : [...others, repo.id])
      onChange({ ...status, repos })
      return true
    } catch (failure) {
      toast(projectId === null ? "Couldn't unlink the repository" : "Couldn't link the repository", { description: (failure as Error).message })
      return false
    }
  }

  const items = (repo: Repo) =>
    projects
      .filter((project) => !project.archived || project.id === repo.projectId)
      .map((project) => ({ value: String(project.id), label: project.name }))

  return (
    <Section
      title="Repositories"
      description={
        accounts
          ? `Installed on ${accounts}. New pull requests from every repository the app can read show in Reviews and on the issues they mention.`
          : 'Install the app on an account or organization, and choose its repositories.'
      }
      onSubmit={(event) => event.preventDefault()}
      rows={[
        ...linked.map((repo) => (
          <Row
            key={repo.id}
            wide
            label={
              <span className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 wrap-anywhere">{repo.fullName}</span>
                {repo.private && <Badge>Private</Badge>}
              </span>
            }
          >
            <Select
              label={`Project for ${repo.fullName}`}
              items={items(repo)}
              value={String(repo.projectId)}
              onValueChange={(value) => link(repo, Number(value))}
              className="min-w-0 flex-1"
            />
            <Button
              type="button"
              variant="ghost"
              aria-label={`Unlink ${repo.fullName}`}
              onClick={() =>
                link(repo, null).then(
                  (done) => done && toast(`Unlinked ${repo.fullName}`, { action: { label: 'Undo', onAction: () => link(repo, repo.projectId) } }),
                )
              }
            >
              <XMarkIcon aria-hidden="true" />
            </Button>
          </Row>
        )),
        ...(unlinked.length && open.length
          ? [
              <Row key="link" label="Link a repository" hint="Brings in its 100 latest pull requests." field={`${pickerKey}-link`}>
                <Combobox
                  key={pickerKey}
                  label="Repository to link"
                  placeholder="Find a repository"
                  emptyText="No repository matches"
                  items={unlinked.map((repo) => ({ value: String(repo.id), label: repo.fullName }))}
                  onValueChange={(value) => {
                    const repo = unlinked.find((one) => String(one.id) === value)
                    if (repo) link(repo, open[0]!.id)
                  }}
                  className="min-w-0 flex-1"
                />
              </Row>,
            ]
          : []),
      ]}
    />
  )
}
