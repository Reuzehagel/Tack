// PostToolUse hook: formats the files Claude just changed (oxfmt, which skips what .oxfmtrc.json ignores), then lints
// them as `pnpm lint` does and hands any finding back so it gets fixed in the same turn (an unused name only as a note).
// After Edit or Write that's the one file; after Bash (sed -i, a script) it's every file in git the command added or
// changed: as PreToolUse on Bash this same hook notes each changed file's modification time, and afterwards takes the
// files new or different. scripts/claude-hooks.test.ts runs it on sample input.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')

const findRoot = (from) => {
  let root = from
  while (!existsSync(join(root, 'package.json')) && dirname(root) !== root) root = dirname(root)
  return root
}

// Lint from the checkout that holds the files: a worktree under .claude/worktrees has its own .oxlintrc.json, and
// linting it from the main checkout loads both configs and fails on the plugin registered twice.
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const file = input.tool_input?.file_path ?? input.tool_response?.filePath
let root = findRoot(file ? dirname(resolve(file)) : resolve(input.cwd ?? projectRoot))
if (!existsSync(join(root, '.oxlintrc.json'))) root = projectRoot

// Every modified or untracked file in git, by its modification time; null outside a git checkout.
const changedFiles = () => {
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--modified', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    return Object.fromEntries(
      out
        .split('\0')
        .filter((name) => name && existsSync(join(root, name)))
        .map((name) => [name, statSync(join(root, name)).mtimeMs]),
    )
  } catch {
    return null
  }
}

const snapshot = join(tmpdir(), `claude-lint-edit-${String(input.tool_use_id ?? input.session_id ?? 'bash').replace(/\W/g, '')}`)
if (input.hook_event_name === 'PreToolUse') {
  const before = changedFiles()
  if (before) writeFileSync(snapshot, JSON.stringify(before))
  process.exit(0)
}

let files = file ? [resolve(file)] : []
if (input.tool_name === 'Bash') {
  const before = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, 'utf8')) : null
  rmSync(snapshot, { force: true })
  const after = before && changedFiles()
  if (!after) process.exit(0)
  files = Object.entries(after)
    .filter(([name, time]) => before[name] !== time)
    .map(([name]) => join(root, name))
}

// A file still in conflict is left as git wrote it: oxfmt rewrites the markers in Markdown (`\=======`, `> > > >`), and
// rerere then records that as the resolution, for every worktree. One outer marker is enough, as a file resolved in
// several edits has. A line of `=======` alone is not: it underlines a Markdown heading.
// git lists an untracked repository as its folder, which has no text to read.
const inConflict = (rel) =>
  statSync(join(root, rel)).isFile() && /^(<{7}|\|{7}|>{7})(?=\s|$)/m.test(readFileSync(join(root, rel), 'utf8'))

const candidates = files
  .filter((path) => existsSync(path))
  .map((path) => relative(root, path))
  // .oxlintrc.json ignores .claude/**, so oxlint would answer "No files found to lint" there.
  .filter((rel) => !/^(\.\.|node_modules|\.claude)[\\/]/.test(rel))
const conflicted = candidates.filter(inConflict)
if (conflicted.length > 0) console.log(`lint-edit: conflict markers in ${conflicted.join(', ')}, so not formatted or linted`)
const rels = candidates.filter((rel) => !conflicted.includes(rel))
if (rels.length === 0) process.exit(0)

const oxfmt = join(root, 'node_modules/oxfmt/bin/oxfmt')
const oxlint = join(root, 'node_modules/oxlint/bin/oxlint')
// While `pnpm install` (or `pnpm worktree:setup`) is still running there's nothing to run yet.
if (!existsSync(oxfmt) || !existsSync(oxlint)) {
  console.log('lint-edit: oxfmt or oxlint not installed yet, so this edit was not formatted or linted')
  process.exit(0)
}

// Formatted first, so `pnpm check`'s `oxfmt --check` never fails on an edit. A file oxfmt can't parse is the
// linter's to report, so its failure is ignored here.
spawnSync(process.execPath, [oxfmt, ...rels], { cwd: root, encoding: 'utf8' })

// oxlint lints only JS and TS. When .oxlintrc.json ignores every file it gets (src/routeTree.gen.ts, which a build
// rewrites), it fails with "No files found to lint" unless told not to.
const lintable = rels.filter((rel) => /\.(tsx?|jsx?|mjs)$/.test(rel))
if (lintable.length === 0) process.exit(0)

const result = spawnSync(process.execPath, [oxlint, '--format', 'json', '--no-error-on-unmatched-pattern', ...lintable], { cwd: root, encoding: 'utf8' })
const output = `${result.stdout}${result.stderr}`
if (/Cannot find module|MODULE_NOT_FOUND/.test(output)) {
  console.log('lint-edit: oxlint is not fully installed yet, so this edit was not linted')
  process.exit(0)
}
let diagnostics
try {
  diagnostics = JSON.parse(result.stdout).diagnostics
} catch {
  if (result.status === 0) process.exit(0)
  process.stderr.write(`oxlint failed on ${lintable.join(', ')}:\n${output}`)
  process.exit(2)
}
const line = (d) => `${d.filename}:${d.labels?.[0]?.span.line ?? 0}:${d.labels?.[0]?.span.column ?? 0}: ${d.severity} ${d.code}: ${d.message}`
// An unused name is often the first of two edits (the import, then the code using it), so it's a note here; pnpm
// check still fails on one that's left. Every other finding, warnings too, blocks as `pnpm lint` would.
const passing = (d) => d.severity === 'warning' && d.code === 'eslint(no-unused-vars)'
const blocking = diagnostics.filter((d) => !passing(d))
if (blocking.length > 0) {
  process.stderr.write(`oxlint found problems in ${lintable.join(', ')}. Fix them before moving on:\n${diagnostics.map(line).join('\n')}\n`)
  process.exit(2)
}
if (diagnostics.length > 0) console.log(`lint-edit: unused so far (fine if your next edit uses it; pnpm check fails on it otherwise):\n${diagnostics.map(line).join('\n')}`)
