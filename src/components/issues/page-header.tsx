import { type ReactNode, useEffect } from 'react'

// pageTitle names the browser tab and history entry; it defaults to the title when that's plain text. null leaves
// it to another header on the page, like the issue's beside the Inbox, whose title is then the page's h1.
// titled: the page shows its title itself, as its h1, below the header, like an issue's.
export default function PageHeader({
  title,
  pageTitle = typeof title === 'string' ? title : undefined,
  titled = false,
  children,
}: {
  title: ReactNode
  pageTitle?: string | null
  titled?: boolean
  children?: ReactNode
}) {
  useEffect(() => {
    if (pageTitle !== null) document.title = pageTitle ? `${pageTitle} · Tack` : 'Tack'
  }, [pageTitle])

  const Heading = titled ? 'div' : pageTitle === null ? 'h2' : 'h1'
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-edge px-4">
      {/* One line in a 48px bar: a long title shortens with an ellipsis instead of wrapping under its controls. */}
      <Heading
        // The shell moves focus here as the page opens (page-focus in the design system).
        tabIndex={Heading === 'h1' ? -1 : undefined}
        className="flex min-w-0 items-center gap-2 font-medium whitespace-nowrap outline-none"
      >
        {typeof title === 'string' ? <span className="truncate">{title}</span> : title}
      </Heading>
      <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
    </header>
  )
}
