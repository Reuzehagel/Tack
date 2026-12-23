# Rolling back a deploy

When a deploy breaks tack.utilo.dev, put the previous Worker version back first and fix the code after.
Untried against production: the first two commands and the third with `--dry-run` ran, the rollback itself never has (TCK-128).

```sh
pnpm exec cf workers deployments list --worker tack   # newest first: the first is live, the second holds the version to go back to
pnpm exec cf workers deployments create --worker tack --strategy percentage --versions '[{"version_id":"<that version_id>","percentage":100}]'
curl -fsS https://tack.utilo.dev/api/health
```

Where the shell mangles the JSON's quotes (PowerShell), put it in a file: `--versions @versions.json`.
Add `--dry-run` to see the request without sending it.
Cloudflare refuses a rollback across a changed secret unless `--bypass-deployment-checks` is set, and keeps the 100 newest versions.

It changes the Worker's code and nothing else: migrations the bad deploy applied stay applied (which is why a migration leaves the previous Worker working, `docs/data/schema-changes.md`), and so do the `deployed` tag and the deploy's issue comments. main still holds the bad commit, so the next `pnpm run deploy` ships it again: tell Nick, then revert or fix it in a PR and deploy that.
