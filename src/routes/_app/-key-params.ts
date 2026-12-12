// Issue and project keys read in capitals (WEB-3) but their URLs are lowercase (/issues/web-3); a link in either case opens the same page.
export const keyParams = {
  parse: ({ key }: { key: string }) => ({ key: key.toUpperCase() }),
  stringify: ({ key }: { key: string }) => ({ key: key.toLowerCase() }),
}
