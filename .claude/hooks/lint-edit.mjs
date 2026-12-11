// PostToolUse hook: lints the file Claude just edited and hands any errors back so they get fixed in the same turn.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const file = input.tool_input?.file_path ?? input.tool_response?.filePath

const rel = file ? relative(root, resolve(file)) : ''
if (!/\.(tsx?|jsx?|mjs)$/.test(rel) || rel.startsWith('..') || rel.startsWith('node_modules') || !existsSync(file)) process.exit(0)

const oxlint = join(root, 'node_modules/oxlint/bin/oxlint')
const result = spawnSync(process.execPath, [oxlint, rel], { cwd: root, encoding: 'utf8' })

if (result.status !== 0) {
  process.stderr.write(`oxlint found problems in ${rel}. Fix them before moving on:\n${result.stdout}${result.stderr}`)
  process.exit(2)
}
