import { ChevronRightIcon, TrashIcon } from '@heroicons/react/16/solid'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import DocumentIconPicker from '@/components/documents/document-icon-picker'
import DocumentIcon from '@/components/documents/document-icon'
import DocumentMeta from '@/components/documents/document-meta'
import EditableText from '@/components/issues/editable-text'
import LinkedIssues from '@/components/issues/linked-issues'
import PageHeader from '@/components/issues/page-header'
import { plainWords } from '@/data/plain-words'
import { deleteDocument, saveDocumentText, useDocument, useDocumentsStatus } from '@/data/documents'
import { uploadImage } from '@/data/uploads'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/design-system/components/dialog'
import RichTextEditor from '@/design-system/components/rich-text-editor'
import { toast } from '@/design-system/components/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import EmptyState from '@/design-system/components/empty-state'
import { maxTitle } from '../../../worker/limits'

export const Route = createFileRoute('/_app/documents/$id')({ component: DocumentPage })

const breadcrumb = (
  <Link to="/documents" className="text-fg-muted hover:text-fg">
    Documents
  </Link>
)

function DocumentPage() {
  const { id } = Route.useParams()
  const document = useDocument(Number(id))
  const status = useDocumentsStatus()
  const navigate = useNavigate()

  // Until the documents arrive, a missing one isn't "not found" yet.
  if (!document && status === 'loading') return <PageHeader title={breadcrumb} pageTitle="Documents" />

  if (!document) {
    return (
      <>
        <PageHeader title="Document not found" />
        <EmptyState>
          This document doesn’t exist or was deleted.{' '}
          <Link to="/documents" className="text-fg-accent hover:underline">
            Back to documents
          </Link>
        </EmptyState>
      </>
    )
  }

  const remove = async () => {
    try {
      await deleteDocument(document.id)
      navigate({ to: '/documents' })
      toast(`${document.title} deleted`)
    } catch (error) {
      toast('Couldn’t delete the document', { description: plainWords((error as Error).message) })
    }
  }

  return (
    <>
      <PageHeader
        pageTitle={document.title}
        title={
          <>
            {breadcrumb}
            <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-fg-subtle" />
            <DocumentIcon document={document} className="size-4" />
            <span className="truncate">{document.title}</span>
          </>
        }
      >
        <Dialog>
          <Tooltip>
            <TooltipTrigger render={<DialogTrigger render={<Button variant="ghost" size="sm" aria-label="Delete document" />} />}>
              <TrashIcon aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>Delete document</TooltipContent>
          </Tooltip>
          <DialogContent size="sm" className="flex flex-col gap-4">
            <DialogTitle>Delete “{document.title}”?</DialogTitle>
            <DialogDescription>It’s deleted for everyone and can’t be restored.</DialogDescription>
            <div className="flex justify-end gap-2">
              <DialogClose render={<Button />}>Cancel</DialogClose>
              <DialogClose render={<Button variant="danger" onClick={remove} />}>Delete document</DialogClose>
            </div>
          </DialogContent>
        </Dialog>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <article className="mx-auto flex max-w-3xl flex-col items-start gap-3 px-6 py-8 md:px-10 md:py-12">
          <DocumentIconPicker document={document} />
          <EditableText
            key={`title-${document.id}`}
            label="Title"
            maxLength={maxTitle}
            value={document.title}
            onSave={(title, base) => saveDocumentText(document.id, 'title', title, base)}
          />
          <DocumentMeta document={document} />
          <LinkedIssues documentId={document.id} />
          <RichTextEditor
            key={document.id}
            label="Content"
            placeholder="Write something, or type / for commands…"
            value={document.content}
            onCommit={(content, base) => saveDocumentText(document.id, 'content', content, base)}
            uploadImage={uploadImage}
            draftKey={`document-${document.id}`}
            className="w-full"
          />
        </article>
      </div>
    </>
  )
}
