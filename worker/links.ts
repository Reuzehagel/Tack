// Tack's own addresses, for what leaves the app: email, webhooks, GitHub and MCP results.

// Where this request reached Tack: https behind a proxy that says so (self-hosted), as Cloudflare's own is.
export function publicOrigin(request: Request) {
  const url = new URL(request.url)
  return request.headers.get('x-forwarded-proto') === 'https' ? `https://${url.host}` : url.origin
}

// The cookie that vouches for the `error` in the address GitHub's way back sends the browser to.
export const problemCookie = '__Host-tack_github_problem'

// An issue's page, or one of its comments there: the app's /issues/$key route and the feed's comment-<id> anchors.
export const issueUrl = (origin: string, key: string, comment?: number) =>
  `${origin}/issues/${key.toLowerCase()}${comment === undefined ? '' : `#comment-${comment}`}`
