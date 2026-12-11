// PostToolUse hook: lints the file Claude just edited and hands any errors back so they get fixed in the same turn.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const file = input.tool_input?.file_path ?? input.tool_response?.filePath

// Lint from the checkout that holds the file: a worktree under .claude/worktrees has its own .oxlintrc.json, and
// linting it from the main checkout loads both configs and fails on the plugin registered twice.
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
let root = file ? dirname(resolve(file)) : projectRoot
while (!existsSync(join(root, 'package.json')) && dirname(root) !== root) root = dirname(root)
if (!existsSync(join(root, '.oxlintrc.json'))) root = projectRoot

const rel = file ? relative(root, resolve(file)) : ''
// .oxlintrc.json ignores .claude/**, so oxlint would answer "No files found to lint" there.
if (!/\.(tsx?|jsx?|mjs)$/.test(rel) || /^(\.\.|node_modules|\.claude)[\\/]/.test(rel) || !existsSync(file)) process.exit(0)

const oxlint = join(root, 'node_modules/oxlint/bin/oxlint')
const result = spawnSync(process.execPath, [oxlint, rel], { cwd: root, encoding: 'utf8' })

if (result.status !== 0) {
  process.stderr.write(`oxlint found problems in ${rel}. Fix them before moving on:\n${result.stdout}${result.stderr}`)
  process.exit(2)
}
