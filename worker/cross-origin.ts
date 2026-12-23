// Whether a write came from a page on another origin, which index.ts refuses: SameSite=Strict still sends the session
// cookie from another address under the same domain, and a sign-in route needs no cookie at all. A token is no such risk:
// a browser never adds one by itself. Browsers say where a request came from in Sec-Fetch-Site, or in Origin when they're
// older; a request with neither isn't a page's (curl, a script).
export function fromAnotherOrigin(request: Request) {
  if (/^(GET|HEAD|OPTIONS)$/.test(request.method) || /^Bearer \S/i.test(request.headers.get('authorization') ?? '')) return false
  const site = request.headers.get('sec-fetch-site')
  if (site) return site !== 'same-origin' && site !== 'none'
  const origin = request.headers.get('origin')
  if (origin === null) return false
  // Hosts, not origins: behind a proxy the request reaches a self-hosted Tack over http. A page elsewhere can't set
  // X-Forwarded-Host, which a proxy that changes Host sends.
  const hosts = [new URL(request.url).host, request.headers.get('x-forwarded-host')?.split(',')[0]!.trim()]
  return !URL.canParse(origin) || !hosts.includes(new URL(origin).host)
}
