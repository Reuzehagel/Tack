import { ArrowDownTrayIcon, ArrowUpTrayIcon } from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import { useId, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { api } from '@/data/api'
import { useProjects } from '@/data/issues'
import Button from '@/design-system/components/button'
import Input from '@/design-system/components/input'
import Select from '@/design-system/components/select'
import { Row, Section, SettingsBody } from './-settings-parts'

export const Route = createFileRoute('/_app/settings/export')({ component: ExportImport })

function pickFile(accept: string, onPick: (file: File) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  input.addEventListener('change', () => input.files?.[0] && onPick(input.files[0]))
  input.click()
}

function ExportImport() {
  const ids = useId()
  const projects = useProjects().filter((project) => !project.archived)
  const [error, setError] = useState<string>()
  const [sourceError, setSourceError] = useState<string>()
  const [pending, setPending] = useState<'tack' | 'linear' | 'github'>()
  const [projectId, setProjectId] = useState<string>()
  const [repo, setRepo] = useState('')
  const [token, setToken] = useState('')
  const project = projects.find((one) => String(one.id) === projectId) ?? projects[0]

  // Every store loads again from the imported data.
  const run = (which: 'tack' | 'linear' | 'github', send: () => Promise<unknown>, then: string, fail: (message: string) => void) => {
    setPending(which)
    setError(undefined)
    setSourceError(undefined)
    send().then(
      () => window.location.assign(then),
      (failure: Error) => {
        fail(failure.message)
        setPending(undefined)
      },
    )
  }

  const importTack = (file: File) => run('tack', () => file.text().then((text) => api('/api/import', { method: 'POST', body: text })), '/', setError)

  const importFrom = (source: 'linear' | 'github', fields: Record<string, string>) =>
    project &&
    run(
      source,
      () => api(`/api/import/${source}`, { method: 'POST', body: JSON.stringify({ project: project.id, ...fields }) }),
      `/projects/${project.key}`,
      setSourceError,
    )

  return (
    <>
      <PageHeader title="Export and import" />
      <SettingsBody>
        <Section
          onSubmit={(event) => event.preventDefault()}
          error={error}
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
            <Row key="import" label="Import" hint="Loads an export into this Tack while it has no issues or documents. You stay signed in.">
              <Button type="button" onClick={() => pickFile('application/json,.json', importTack)} disabled={!!pending}>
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
          error={sourceError}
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
            <Row key="linear" label="Linear" hint="The CSV file from Linear's export.">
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
              hint="Needed for a private repository Tack's GitHub App can't read. Used once, not kept."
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
    </>
  )
}
