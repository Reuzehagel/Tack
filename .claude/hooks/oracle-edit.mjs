// PreToolUse hook: the first change of an oracle-owned file in a session (a `--source` file of `pnpm oracles`, or an
// `*.oracle.test.ts(x)` or `*.oracle.model.ts` file; `pnpm oracles --owned` lists them), by Edit or Write or by a Bash
// command that writes it (sed -i, a redirect, tee, mv, cp), is refused once with a pointer to docs/oracles.md, unless
// the session's transcript shows the whole doc read already.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const file = input.tool_input?.file_path
const command = input.tool_name === 'Bash' ? String(input.tool_input?.command ?? '') : ''
if (!file && !command) process.exit(0)

// The checkout that holds the file: a worktree under .claude/worktrees has its own package.json.
let root = file ? dirname(resolve(file)) : resolve(input.cwd ?? '.')
while (!existsSync(join(root, 'package.json')) && dirname(root) !== root) root = dirname(root)
const script = existsSync(join(root, 'package.json')) ? JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts?.oracles : undefined
const sources = [...(script ?? '').matchAll(/--source\s+(\S+)/g)].flatMap((m) => m[1].split(','))
const owned = (rel) => sources.includes(rel) || /\.oracle\.(test|model)\.tsx?$/.test(rel)

let rel
if (file) {
  rel = relative(root, resolve(file)).replaceAll('\\', '/')
  if (!owned(rel)) process.exit(0)
} else {
  // shortcut: a command that writes owned files by other means (a node script) gets through; widen this if one does.
  const clean = (path) => path.replace(/^\.\//, '')
  const redirected = [...command.matchAll(/(?<![\d&])>>?\s*['"]?([\w./-]+)/g)].map((m) => clean(m[1]))
  const writes = /\bsed\b[^|;&]*\s-i|\bperl\b[^|;&]*\s-\w*i|\btee\b|\bmv\b|\bcp\b/.test(command)
  const named = writes ? (command.match(/[\w./-]+\.(?:tsx?|mjs)\b/g) ?? []).map(clean) : []
  rel = [...redirected, ...named].find(owned)
  if (!rel) process.exit(0)
}

const marker = join(tmpdir(), `tack-oracle-hook-${String(input.session_id).replace(/\W/g, '')}`)
if (existsSync(marker)) process.exit(0)
writeFileSync(marker, '')

// The whole doc read earlier in this session is enough, from any checkout's copy: a Read with no offset or limit, or a
// shell command that prints all of it (cat, type or Get-Content, not piped on to head or the like).
const transcript = input.transcript_path && existsSync(input.transcript_path) ? readFileSync(input.transcript_path, 'utf8') : ''
if (/"name":"Read","input":\{"file_path":"[^"]*docs(?:\\\\|\/)oracles\.md"\}/.test(transcript)) process.exit(0)
const commands = [...transcript.matchAll(/"name":"(?:Bash|PowerShell)","input":\{"command":("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]))
const printsDoc = /(?:^|[;&|(]\s*)(?:cat|type|Get-Content|gc)\s+['"]?[^\s'"|;&]*docs[\\/]oracles\.md['"]?\s*(?:$|[;&)])/m
if (commands.some((command) => printsDoc.test(command))) process.exit(0)

process.stderr.write(
  `${rel} is oracle-owned (checked by \`pnpm oracles\`). Read docs/oracles.md in full before changing it: its laws belong to Nick, and the work goes oracle first. This change was stopped once; retry it after reading.\n`,
)
process.exit(2)
