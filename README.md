<div align="center">

<img src="public/favicon.svg" alt="" width="72">

# Tack

**A small, fast issue tracker, in the spirit of Linear.**

Projects, a list and a board, an Inbox, documents, and agents that work over MCP.<br>
Runs on Cloudflare, or on your own machine with one command.

<img src="docs/images/issues.png" alt="The issue list, grouped by status, with priorities, labels and assignees" width="100%">

</div>

## Features

- **Issues** with status, priority, labels, an assignee, a due date, sub-issues and relations (blocks, related, duplicate). Edit the title and description in place.
- **List and board**, grouped and sub-grouped by any field, filtered by field from one menu, ordered by hand or by any column. Drag rows between groups or cards between columns.
- **Projects** with their own keys (`WEB-3`). Renaming or rekeying keeps old links working.
- **⌘K** for every action, plus search across issue titles, keys, descriptions and documents.
- **Rich text in Markdown**: a `/` menu, pasted images, and code blocks highlighted as you type.
- **Comments** with replies, reactions and @mentions.
- **Inbox** for mentions, replies and changes to your issues. Archive what's handled, and read each issue beside the list.
- **Documents** with icons, who last edited them, and links to issues.
- **GitHub**: a pull request that mentions `TCK-12` shows on the issue, and merging it moves the issue to Done.
- **Agents over MCP**: give Claude a token and it can read, create and update issues, comment and work through its own Inbox.
- **Light and dark**, keyboard shortcuts throughout (`C` to create, `G` then a key to go, `J`/`K` to step), and layouts that work on a phone.

<img src="docs/images/inbox.png" alt="The Inbox, with an issue open beside the list" width="100%">

## Run it

Tack is one Cloudflare Worker serving a React app. You can host it in either of two ways, from the same code and the same database migrations.

### On Cloudflare

```sh
pnpm install
pnpm run deploy            # checks, migrates the D1 database, deploys
```

Then open the Worker's address: the first visit makes your account, and Settings → Members invites everyone else.

The Worker's bindings (D1, R2, rate limiting, the daily cron) are set in [`cloudflare.config.ts`](cloudflare.config.ts).

### On your own machine

```sh
pnpm install
pnpm build
pnpm start                 # migrates, then serves http://127.0.0.1:3000
```

Or with Docker:

```sh
docker build -t tack .
docker run -d --name tack -p 3000:3000 -v tack-data:/app/data --restart unless-stopped tack
```

Either way, the first visit makes your account. Self-hosted Tack keeps its data in one folder: a SQLite database and your uploads. Serve it over https (Caddy or Tailscale Serve both work), because sign-in cookies are `Secure`. [`docs/self-hosting.md`](docs/self-hosting.md) covers settings, backups and updates.

## Develop

```sh
pnpm install
pnpm db:migrate && pnpm db:seed   # a local database with sample projects
pnpm dev-login                    # signs you in as the sample user, Ada
pnpm dev                          # http://localhost:5173
```

`pnpm check` runs the typecheck, lint, format check and tests at the same time. The pre-commit hook runs it too.

**Built with** React 19, TanStack Router, Tailwind v4, Tiptap and ui-sdk on the front end. On the back end, a Cloudflare Worker with D1 and R2, or Node with `node:sqlite` when self-hosted.

| Read this                                                               | Before changing                                                       |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| [`docs/app.md`](docs/app.md)                                            | A page, a component, documents, labels, projects or accounts          |
| [`docs/data.md`](docs/data.md)                                          | A route, a table, the Inbox, uploads or the GitHub webhook            |
| [`docs/oracles.md`](docs/oracles.md)                                    | The Worker's request parsers, which property-based oracle tests guard |
| [`.claude/skills/design-system`](.claude/skills/design-system/SKILL.md) | Any UI: the component index, conventions and rules                    |
| [`docs/roadmap.md`](docs/roadmap.md)                                    | What was built and dropped; what's next is in Tack's own TCK project  |
