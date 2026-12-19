import type { Document } from '@/data/documents'
import { excerpt, holds, searchableText } from '@/design-system/search-text'

// Fewer than issues: documents list after them in the palette, and the actions should stay in view.
export const documentSearchLimit = 5

// The documents the palette lists for its search text: titles holding it first, then the ones whose text does, each
// kind in the documents' own order (the store keeps the newest edit first). `detail` is the words around a match in
// the text, for a document its title doesn't explain.
// limit: the Documents page lists every match (Infinity).
export function searchDocuments(documents: Document[], query: string, limit = documentSearchLimit): { document: Document; detail?: string }[] {
  if (!query.trim()) return []
  const titled = documents.filter((document) => holds(document.title, query))
  const inText = documents.flatMap((document) => {
    if (holds(document.title, query)) return []
    const detail = excerpt(searchableText(document.content), query)
    return detail === undefined ? [] : [{ document, detail }]
  })
  return [...titled.map((document) => ({ document })), ...inText].slice(0, limit)
}
