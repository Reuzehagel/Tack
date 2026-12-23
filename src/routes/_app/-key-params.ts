// Issue and project keys read in capitals (WEB-3) but their URLs are lowercase (/issues/web-3); a link in either case opens the same page.
export const keyParams = {
  parse: ({ key }: { key: string }) => ({ key: key.toUpperCase() }),
  stringify: ({ key }: { key: string }) => ({ key: key.toLowerCase() }),
}

// An address with its key in lowercase, as the app's own links write it. The shell sends any other to it, since a link
// marks itself as the current page (a sidebar project, an Inbox row) by comparing addresses exactly.
export const lowercaseKey = (href: string) => href.replace(/^\/(?:issues|inbox|projects)\/[a-z0-9-]+(?=[/?#]|$)/i, (path) => path.toLowerCase())
