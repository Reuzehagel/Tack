// Where to go after signing in: the path, search and hash of `to` when it's a page on `origin`, or undefined. A path that
// starts with two slashes is refused too: `/.//evil.example` is on this origin, yet its path alone is an address elsewhere.
export function localPath(to: string, origin: string) {
  if (!URL.canParse(to, origin)) return undefined
  const url = new URL(to, origin)
  return url.origin === origin && !url.pathname.startsWith('//') ? url.pathname + url.search + url.hash : undefined
}
