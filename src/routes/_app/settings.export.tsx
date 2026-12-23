import { ArrowDownTrayIcon, ArrowUpTrayIcon } from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import { useId, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { api } from '@/data/api'
import { useDocuments } from '@/data/documents'
import { type Project, useIssues, useIssuesStatus, useLabels, useProjects } from '@/data/issues'
import { plainWords } from '@/data/plain-words'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import Select from '@/design-system/components/select'
import { Row, Section, SettingsBody, pickFile } from './-settings-parts'

export const Route = createFileRoute('/_app/settings/export')({ component: ExportImport })

type Source = 'tack' | 'linear' | 'github'

// The project every new Tack starts with (migration 0013), as long as nobody changed it.
const isStarter = (project: Project) => project.id === 1 && project.name === 'Tack' && project.key === 'TCK' && !project.archived

const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`

function ExportImport() {
  const ids = useId()
  const allProjects = useProjects()
  const projects = allProjects.filter((project) => !project.archived)
  const labels = useLabels()
  const hasWork = useIssues().length + useDocuments().length > 0
  const loaded = useIssuesStatus() === 'ready'
  const [error, setError] = useState<{ from: Source; message: string }>()
  const [pending, setPending] = useState<Source>()
  // An export picked while there are projects or labels it would replace, waiting for a yes.
  const [replacing, setReplacing] = useState<File>()
  const [projectId, setProjectId] = useState<string>()
  const [repo, setRepo] = useState('')
  const [token, setToken] = useState('')
  const project = projects.find((one) => String(one.id) === projectId) ?? projects[0]

  // Every store loads again from the imported data.
  const run = (from: Source, send: () => Promise<unknown>, then: string) => {
    setPending(from)
    setError(undefined)
    send().then(
      () => window.location.assign(then),
      (failure: Error) => {
        setError({ from, message: plainWords(failure.message) })
        setPending(undefined)
      },
    )
  }

  const importTack = (file: File) => run('tack', () => file.text().then((text) => api('/api/import', { method: 'POST', body: text })), '/')

  // Import empties the projects and labels first. A Tack with issues or documents refuses the file, so it isn't asked about.
  const made = allProjects.filter((one) => !isStarter(one)).length
  const lost = [made && count(made, 'project'), labels.length && count(labels.length, 'label')].filter(Boolean).join(' and ')
  const pickTack = (file: File) => (lost && !hasWork ? setReplacing(file) : importTack(file))
  const errorOf = (from: Source) => (error?.from === from ? error.message : undefined)

  const importFrom = (source: 'linear' | 'github', fields: Record<string, string>) =>
    project &&
    run(
      source,
      () => api(`/api/import/${source}`, { method: 'POST', body: JSON.stringify({ project: project.id, ...fields }) }),
      `/projects/${project.key}`,
    )

  return (
    <>
      <PageHeader title="Export and import" />
      <SettingsBody>
        <Section
          error={errorOf('tack')}
          rows={[
            <Row
              key="export"
              label="Export"
              hint="Projects, issues, comments, labels, documents, people and images, in one file. Passwords and tokens stay here."
            >
              <Button render={<a href="/api/export" download />}>
                <ArrowDownTrayIcon aria-hidden="true" />
                <span>Export</span>
              </Button>
            </Row>,
            <Row
              key="import"
              label="Import"
              hint="Loads an export into a Tack with no issues or documents, replacing its projects and labels. You stay signed in."
            >
              <Button type="button" onClick={() => pickFile('application/json,.json', pickTack)} disabled={!!pending || !loaded}>
                <ArrowUpTrayIcon aria-hidden="true" />
                <span>{pending === 'tack' ? 'Importing…' : 'Import'}</span>
              </Button>
            </Row>,
          ]}
        />
        <Section
          title="From another tracker"
          description="Issues join the project you pick, beside any already there. People are matched to members by email, name or GitHub account."
          onSubmit={(event) => {
            event.preventDefault()
            importFrom('github', { repo, token })
          }}
          error={errorOf('github')}
          rows={[
            <Row key="project" label="Project" wide>
              <Select
                label="Project"
                items={projects.map((one) => ({ value: String(one.id), label: one.name }))}
                value={project && String(project.id)}
                onValueChange={setProjectId}
                className="w-full"
              />
            </Row>,
            <Row key="linear" label="Linear" hint="The CSV file from Linear’s export." error={errorOf('linear')}>
              <Button
                type="button"
                onClick={() => pickFile('text/csv,.csv', (file) => file.text().then((csv) => importFrom('linear', { csv })))}
                disabled={!!pending || !project}
              >
                <ArrowUpTrayIcon aria-hidden="true" />
                <span>{pending === 'linear' ? 'Importing…' : 'Import CSV'}</span>
              </Button>
            </Row>,
            <Row key="repo" label="GitHub repository" field={`${ids}-repo`} hint="Its issues, with their comments and labels.">
              <Input id={`${ids}-repo`} placeholder="owner/name" value={repo} onValueChange={setRepo} autoComplete="off" className="min-w-0 flex-1" />
            </Row>,
            <Row
              key="token"
              label="GitHub token"
              field={`${ids}-token`}
              hint="Needed for a private repository Tack’s GitHub App can’t read. Used once, not kept."
            >
              <Input
                id={`${ids}-token`}
                type="password"
                placeholder="Optional"
                value={token}
                onValueChange={setToken}
                autoComplete="off"
                className="min-w-0 flex-1"
              />
            </Row>,
          ]}
          action={
            <Button type="submit" disabled={!!pending || !project || !repo.trim()}>
              {pending === 'github' ? 'Importing…' : 'Import from GitHub'}
            </Button>
          }
        />
      </SettingsBody>

      <Dialog open={replacing !== undefined} onOpenChange={(open) => !open && setReplacing(undefined)}>
        <DialogContent size="sm" className="flex flex-col gap-4">
          <DialogTitle>Replace this Tack’s projects and labels?</DialogTitle>
          <DialogDescription>Importing deletes {lost} here and puts the file’s in their place. This can’t be undone.</DialogDescription>
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <DialogClose render={<Button variant="danger" />} onClick={() => replacing && importTack(replacing)}>
              Replace and import
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
