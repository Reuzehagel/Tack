// Images: stored in R2 (binding UPLOADS) with a row in `uploads`, served to signed-in people only.
import { sweepUploads } from '../sweep-uploads'
import { MAX_UPLOAD_BYTES, checkUpload } from '../uploads'
import { devUser } from './dev'
import { type Route, error } from './table'

// Checks a file sent as the raw request body and stores it: the URL it's served at, or the error to answer.
export async function storeUpload(request: Request, env: Env, userId: string): Promise<string | Response> {
  if (Number(request.headers.get('content-length')) > MAX_UPLOAD_BYTES) return error(413, 'Images can be up to 10 MB')
  const bytes = new Uint8Array(await request.arrayBuffer())
  const checked = checkUpload(bytes)
  if (!checked.ok) return error(checked.status, checked.error)
  const id = crypto.randomUUID()
  // The row first: a row whose file never arrived is swept like any other, a file with no row would never be.
  await env.DB.prepare('INSERT INTO uploads (id, uploaded_by) VALUES (?, ?)').bind(id, userId).run()
  await env.UPLOADS.put(id, bytes, { httpMetadata: { contentType: checked.type }, customMetadata: { uploadedBy: userId } })
  return `/api/uploads/${id}`
}

export const uploadRoutes: Route[] = [
  // A file as the raw request body; the answer is the URL it's served at.
  [
    'POST',
    '/api/uploads',
    async ({ request, env, user }) => {
      const stored = await storeUpload(request, env, user.id)
      return stored instanceof Response ? stored : Response.json({ url: stored }, { status: 201 })
    },
  ],

  // `cf dev` has no way to fire the Cron Trigger, so under `pnpm dev` on localhost this runs the sweep now. Elsewhere
  // it's a 404 like any unknown route.
  [
    'POST',
    '/api/dev/sweep-uploads',
    async ({ request, env }) =>
      (await devUser(request, env)) ? Response.json({ deleted: await sweepUploads(env, Date.now()) }) : error(404, 'Not found'),
  ],

  // Private like every other route: only signed-in people see uploads. An id never changes what it holds.
  [
    'GET',
    /^\/api\/uploads\/([0-9a-f-]{36})$/,
    async ({ env, params }) => {
      const object = await env.UPLOADS.get(params[0]!)
      if (!object) return error(404, 'No such upload')
      const headers = new Headers({
        'cache-control': 'private, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
        etag: object.httpEtag,
      })
      object.writeHttpMetadata(headers)
      return new Response(object.body, { headers })
    },
  ],
]
