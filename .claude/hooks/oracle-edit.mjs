// PreToolUse hook: the first edit of an oracle-owned file in a session (a `--source` file of `pnpm oracles`, or an
// `*.oracle.test.ts(x)` or `*.oracle.model.ts` file) is refused once with a pointer to docs/oracles.md, so the doc is read before the edit.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const file = input.tool_input?.file_path
if (!file) process.exit(0)

// The checkout that holds the file: a worktree under .claude/worktrees has its own package.json.
let root = dirname(resolve(file))
while (!existsSync(join(root, 'package.json')) && dirname(root) !== root) root = dirname(root)
const rel = relative(root, resolve(file)).replaceAll('\\', '/')

const script = existsSync(join(root, 'package.json')) ? JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts?.oracles : undefined
const sources = [...(script ?? '').matchAll(/--source\s+(\S+)/g)].flatMap((m) => m[1].split(','))
if (!sources.includes(rel) && !/\.oracle\.(test|model)\.tsx?$/.test(rel)) process.exit(0)

const marker = join(tmpdir(), `tack-oracle-hook-${String(input.session_id).replace(/\W/g, '')}`)
if (existsSync(marker)) process.exit(0)
writeFileSync(marker, '')

process.stderr.write(
  `${rel} is oracle-owned (checked by \`pnpm oracles\`). Read docs/oracles.md in full before changing it: its laws belong to Nick, and the work goes oracle first. This edit was stopped once; retry it after reading.\n`,
)
process.exit(2)
