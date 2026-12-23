# Uploads

Images pasted or dropped into a description, document, comment or the new-issue dialog are stored by `POST /api/uploads` (`cf dev` keeps a local bucket under `.cloudflare/state`) and kept in the text as `![name](/api/uploads/<id>)`.
`uploadImage(file)` in `src/data/uploads.ts` is what the fields get as their `uploadImage` prop; it first shrinks a picture over 2560px on its long side (or over 2 MB) in the browser (`src/data/shrink-image.ts`): a JPEG stays JPEG, a photo becomes JPEG, a screenshot or anything transparent stays PNG, and a GIF goes as it is.

That text is the only link to an upload: an issue's description, a comment or reply (`issue_events.body`), or a document.
A new kind of text that can hold images needs a line in `texts` in `worker/sweep-uploads.ts`, or its images get deleted.

A Cron Trigger (`cloudflare.config.ts`, daily at 03:00 UTC) runs `sweepUploads`.
It reads every text that mentions `/api/uploads/` once (and every picture, `users.avatar_url`), sets `last_seen` to now on every upload they name, then deletes each upload whose `last_seen` is more than two days old: the R2 file first, then the row, so a failed delete is tried again the next day.
Two days against a daily sweep means an image lives at least a day after the last text using it lets go (time to undo, or to cut it from one text and paste it into another), and a new one at least two days before it has to be in a saved text.
An image in two texts stays while either holds it.
Uploads from before migration 0019 have no row and are never swept: nothing was deployed then, so only local dev buckets hold any.

`cf dev` can't fire a Cron Trigger, so under `pnpm dev` on localhost `POST /api/dev/sweep-uploads` runs the sweep now and answers the ids it deleted (anywhere else it's a 404, or a 401 signed out).
`pnpm db:sql "UPDATE uploads SET last_seen = '2000-01-01'"` first makes every unused upload old enough to go.
