import { useNavigate } from '@tanstack/react-router'
import { createDocument } from '@/data/documents'
import { toast } from '@/design-system/components/toast'

export function useNewDocument() {
  const navigate = useNavigate()
  return () =>
    createDocument().then(
      (document) => navigate({ to: '/documents/$id', params: { id: String(document.id) } }),
      (error: Error) => toast('Couldn’t create a document', { description: error.message }),
    )
}
