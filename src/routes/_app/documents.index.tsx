import { PlusIcon } from '@heroicons/react/16/solid'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import DocumentControls, { DocumentSearch } from '@/components/documents/document-controls'
import DocumentList from '@/components/documents/document-list'
import { shown, useDocumentView } from '@/components/documents/document-view'
import PageHeader from '@/components/issues/page-header'
import { createDocument, useDocuments, useDocumentsStatus } from '@/data/documents'
import { useIssues } from '@/data/issues'
import Button from '@/design-system/components/button'
import { toast } from '@/design-system/components/toast'
import EmptyState from '@/design-system/components/empty-state'

export const Route = createFileRoute('/_app/documents/')({ component: Documents })

function useNewDocument() {
  const navigate = useNavigate()
  return async () => {
    try {
      const document = await createDocument()
      navigate({ to: '/documents/$id', params: { id: String(document.id) } })
    } catch (error) {
      toast('Couldn’t create a document', { description: (error as Error).message })
    }
  }
}

function Documents() {
  const documents = useDocuments()
  const status = useDocumentsStatus()
  const newDocument = useNewDocument()
  const view = useDocumentView()
  const issues = useIssues()
  const linkedIds = new Set(issues.flatMap((issue) => issue.documents))
  const rows = shown(documents, view, linkedIds)

  return (
    <>
      <PageHeader title="Documents">
        <DocumentControls documents={documents} linkedIds={linkedIds} />
        <Button size="sm" variant="ghost" onClick={newDocument}>
          <PlusIcon aria-hidden="true" />
          <span className="max-sm:sr-only">New document</span>
        </Button>
      </PageHeader>
      {documents.length > 0 && <DocumentSearch />}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {status === 'error' && <EmptyState>Couldn’t load documents. Reload to try again.</EmptyState>}
        {status === 'ready' && documents.length === 0 && (
          <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <p className="text-pretty text-fg-muted">No documents yet. Keep specs, notes and plans here, next to the issues.</p>
            <Button onClick={newDocument}>
              <PlusIcon aria-hidden="true" />
              <span>New document</span>
            </Button>
          </div>
        )}
        {documents.length > 0 && rows.length === 0 && <EmptyState>No documents match.</EmptyState>}
        {rows.length > 0 && <DocumentList rows={rows} date={view.ordering === 'created' ? 'created' : 'updated'} />}
      </div>
    </>
  )
}
