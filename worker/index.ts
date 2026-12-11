export default {
  fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/api/health') return Response.json({ ok: true })
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>
