// Server push (TCK-177): one Durable Object holds a WebSocket per open tab, and each write tells every tab what changed,
// so its stores load again (src/data/live.ts). No data goes over the socket. A plain class rather than DurableObject
// from cloudflare:workers, which Node can't import: server/platform.ts stands in for it on the self-hosted server.
import { type Change, topicsOf } from './topics'

export class Changes {
  state: DurableObjectState
  constructor(state: DurableObjectState) {
    this.state = state
    // The app's keepalive, answered without waking the object.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  // An upgrade from GET /api/changes, which the Worker has already signed in; or a POST of a Change from notify().
  async fetch(request: Request) {
    if (request.headers.get('upgrade') === 'websocket') {
      const { 0: client, 1: server } = new WebSocketPair()
      this.state.acceptWebSocket(server)
      return new Response(null, { status: 101, webSocket: client })
    }
    const text = await request.text()
    for (const socket of this.state.getWebSockets()) {
      try {
        socket.send(text)
      } catch {
        // Closing already; the tab reconnects and loads everything.
      }
    }
    return new Response(null, { status: 204 })
  }
}

// The object's namespace: ctx.exports types a class that isn't cloudflare:workers' DurableObject as never. Absent when a
// test calls the Worker's fetch directly.
export const changesOf = (ctx: ExecutionContext | undefined) => (ctx?.exports as { Changes?: DurableObjectNamespace } | undefined)?.Changes

// Tells every open tab, after the write committed; a failure never fails the change.
export async function notify(ctx: ExecutionContext | undefined, tab: string | null, paths: string[]) {
  const topics = [...new Set(paths.flatMap(topicsOf))]
  const changes = changesOf(ctx)
  if (topics.length === 0 || !changes) return
  const change: Change = { tab: tab?.slice(0, 40) ?? null, topics }
  try {
    await changes.getByName('all').fetch('https://changes/', { method: 'POST', body: JSON.stringify(change) })
  } catch (cause) {
    console.error('Telling the open tabs failed', cause)
  }
}
