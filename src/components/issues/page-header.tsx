import { type ReactNode, useEffect } from 'react'

// pageTitle names the browser tab and history entry; it defaults to the title when that's plain text. null leaves
// it to another header on the page, like the issue's beside the Inbox.
export default function PageHeader({
  title,
  pageTitle = typeof title === 'string' ? title : undefined,
  children,
}: {
  title: ReactNode
  pageTitle?: string | null
  children?: ReactNode
}) {
  useEffect(() => {
    if (pageTitle !== null) document.title = pageTitle ? `${pageTitle} · Tack` : 'Tack'
  }, [pageTitle])

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-edge px-4">
      {/* One line in a 48px bar: a long title shortens with an ellipsis instead of wrapping under its controls. */}
      <h1 className="flex min-w-0 items-center gap-2 font-medium whitespace-nowrap">
        {typeof title === 'string' ? <span className="truncate">{title}</span> : title}
      </h1>
      <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
    </header>
  )
}
