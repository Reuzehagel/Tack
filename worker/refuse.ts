// A check that must still hold as a batch writes: when condition is true this statement fails, and with it the whole
// batch, so a request that got in after the route's own check can't slip past it. json() refuses text that isn't JSON.
export const refuseWhen = (db: D1Database, condition: string, ...binds: unknown[]) =>
  db.prepare(`SELECT json(CASE WHEN ${condition} THEN 'refused' ELSE 'null' END)`).bind(...binds)
export const wasRefused = (cause: unknown) => String(cause).includes('malformed JSON')

// Runs a check and the batch that refuses when the check no longer holds, again from the check each time it's refused.
export async function retryRefused<T>(run: () => Promise<T>): Promise<T> {
  for (let left = 4; ; left--) {
    try {
      return await run()
    } catch (cause) {
      if (!left || !wasRefused(cause)) throw cause
    }
  }
}
