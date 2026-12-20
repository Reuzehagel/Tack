import { ArrowDownTrayIcon, ArrowUpTrayIcon } from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { api } from '@/data/api'
import Button from '@/design-system/components/button'
import { Row, Section, SettingsBody } from './-settings-parts'

export const Route = createFileRoute('/_app/settings/export')({ component: ExportImport })

function ExportImport() {
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)

  const importFile = (file: File) => {
    setPending(true)
    setError(undefined)
    file
      .text()
      .then((text) => api('/api/import', { method: 'POST', body: text }))
      .then(
        // Every store loads again from the imported Tack.
        () => window.location.assign('/'),
        (failure: Error) => setError(failure.message),
      )
      .finally(() => setPending(false))
  }

  const pick = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'application/json,.json'
    input.addEventListener('change', () => input.files?.[0] && importFile(input.files[0]))
    input.click()
  }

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
              <Button type="button" onClick={pick} disabled={pending}>
                <ArrowUpTrayIcon aria-hidden="true" />
                <span>{pending ? 'Importing…' : 'Import'}</span>
              </Button>
            </Row>,
          ]}
        />
      </SettingsBody>
    </>
  )
}
