import { useEffect } from 'react'
import type { Change, Topic } from '../../worker/topics'
import { tab } from './api'
import { reloadIssues } from './issues'

// Server push (worker/changes.ts): while anything listens, one WebSocket to /api/changes says what other tabs, people,
// agents and GitHub changed, and each store loads it again. The stores' own polling stays as the fallback.
export type { Topic }
type Handler = (topics: Topic[]) => void

const handlers = new Set<Handler>()
let socket: WebSocket | undefined
let retry: number | undefined
let delay = 1_000
// Whether a socket was ever open: after a drop, the next open loads everything, since changes went by unheard.
let dropped = false

const emit = (topics: Topic[]) => handlers.forEach((handler) => handler(topics))

function connect() {
  const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/changes`)
  socket = ws
  // Keeps the connection busy, so no proxy on the way closes it as idle; the server answers "pong".
  const ping = window.setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), 30_000)
  ws.onopen = () => {
    delay = 1_000
    if (dropped) emit(['issues', 'documents', 'inbox'])
    dropped = true
  }
  ws.onmessage = (message: MessageEvent<string>) => {
    if (message.data === 'pong') return
    const change = JSON.parse(message.data) as Change
    if (change.tab !== tab) emit(change.topics)
  }
  ws.onclose = () => {
    window.clearInterval(ping)
    if (socket !== ws) return
    socket = undefined
    retry = window.setTimeout(connect, delay)
    delay = Math.min(delay * 2, 60_000)
  }
}

// Calls handler with each change's topics until the returned function is called.
export function onChange(handler: Handler) {
  handlers.add(handler)
  if (handlers.size === 1) connect()
  return () => {
    handlers.delete(handler)
    if (handlers.size > 0) return
    window.clearTimeout(retry)
    const ws = socket
    socket = undefined
    ws?.close()
  }
}

// The issue list (with labels, projects and people) loads again on any change but documents and the Inbox. Mounted by
// the app shell, so the socket is open while you're signed in.
export function useLiveIssues() {
  useEffect(() => onChange((topics) => topics.some((topic) => topic !== 'documents' && topic !== 'inbox') && reloadIssues()), [])
}

// One issue's feed (activity, pull requests) loads again when that issue changes, or everything might have.
export function useLiveIssue(number: number, load: (number: number) => unknown) {
  useEffect(() => onChange((topics) => (topics.includes(number) || topics.includes('issues')) && load(number)), [number, load])
}
