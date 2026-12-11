import { PlusIcon } from '@heroicons/react/16/solid'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import DocumentList from '@/components/documents/document-list'
import PageHeader from '@/components/issues/page-header'
import { createDocument, useDocuments, useDocumentsStatus } from '@/data/documents'
import Button from '@/design-system/components/button'
import { toast } from '@/design-system/components/toast'

export const Route = createFileRoute('/_app/documents/')({ component: Documents })

// Creates an empty document and opens it.
function useNewDocument() {
  const navigate = useNavigate()
  return async () => {
    try {
      const document = await createDocument()
      navigate({ to: '/documents/$id', params: { id: String(document.id) } })
    } catch (error) {
      toast("Couldn't create a document", { description: (error as Error).message })
    }
  }
}

function Documents() {
  const documents = useDocuments()
  const status = useDocumentsStatus()
  const newDocument = useNewDocument()

  return (
    <>
      <PageHeader title="Documents">
        <Button size="sm" variant="ghost" onClick={newDocument}>
          <PlusIcon aria-hidden="true" />
          <span>New document</span>
        </Button>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {status === 'error' && <p className="px-4 py-12 text-center text-pretty text-fg-muted">Couldn’t load documents. Reload to try again.</p>}
        {status === 'ready' && documents.length === 0 && (
          <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
            <p className="text-pretty text-fg-muted">No documents yet. Keep specs, notes and plans here, next to the issues.</p>
            <Button onClick={newDocument}>
              <PlusIcon aria-hidden="true" />
              <span>New document</span>
            </Button>
          </div>
        )}
        {documents.length > 0 && <DocumentList documents={documents} />}
      </div>
    </>
  )
}
