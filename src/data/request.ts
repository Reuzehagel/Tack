// What api() and the signed-out pages' requests (src/data/session.ts) share.

// The person this tab shows, sent with api()'s requests: the Worker refuses them once another tab signed in as someone else.
let shownUser: string | undefined
export const setShownUser = (id: string | undefined) => (shownUser = id)
export const shownUserHeader = (): Record<string, string> => (shownUser ? { 'x-tack-user': shownUser } : {})

const unreachable = 'Couldn’t reach the server. Check your connection and try again.'

// fetch, whose own error for a lost connection is the browser's, like "Failed to fetch".
export async function request(path: string, init?: RequestInit) {
  try {
    return await fetch(path, init)
  } catch {
    throw new Error(unreachable)
  }
}

// What a refused request says went wrong. An answer that isn't JSON comes from something in front of Tack, like a proxy.
export async function failureOf(response: Response) {
  const answer = (await response.json().catch(() => null)) as { error?: string } | null
  return answer?.error ?? 'Something went wrong on the server. Try again.'
}

// The JSON of an answer that went well. One cut off on its way counts as a lost connection.
export async function bodyOf<T>(response: Response) {
  if (response.status === 204) return null as T
  try {
    return (await response.json()) as T
  } catch {
    throw new Error(unreachable)
  }
}
