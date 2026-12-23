import { useNavigate } from '@tanstack/react-router'
import { createDocument } from '@/data/documents'
import { toast } from '@/design-system/components/toast'
import { focusTitleNext } from '@/design-system/page-focus'

// Opens it with its title, "Untitled", selected, to type over.
export function useNewDocument() {
  const navigate = useNavigate()
  return () =>
    createDocument().then(
      (document) => {
        focusTitleNext()
        return navigate({ to: '/documents/$id', params: { id: String(document.id) } })
      },
      (error: Error) => toast('Couldn’t create a document', { description: error.message }),
    )
}
