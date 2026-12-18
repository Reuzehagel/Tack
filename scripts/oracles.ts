// pnpm oracles: oracle-gaps with the arguments given. oracle-gaps exits 0 whatever its gaps; this exits 0 only when
// its run ends with one `oracle-gaps: done completed, 0 gaps` line. A full run (exactly the `oracles` script's
// arguments, nothing narrowing it) that passes stamps the tree on disk (scripts/gate-stamp.ts), so the pre-commit
// hook and `pnpm run deploy` skip the full gap check on it.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { diskTree, stamp } from './gate-stamp.ts'

export const passed = (output: string) => {
  const [done, ...others] = new Set(output.match(/^oracle-gaps: done.*$/gm)?.map((line) => line.trim()))
  return others.length === 0 && /^oracle-gaps: done completed, 0 gaps\b/.test(done ?? '')
}

export const isFullRun = (script: string, args: string[]) => script.split(/\s+/).slice(2).join(' ') === args.join(' ')

if (import.meta.main) {
  const args = process.argv.slice(2)
  const cwd = process.cwd()
  const full = isFullRun(JSON.parse(readFileSync('package.json', 'utf8')).scripts.oracles, args)
  const tree = full ? diskTree(cwd) : null
  let output = ''
  const child = spawn(['oracle-gaps', ...args].join(' '), { shell: true, stdio: ['inherit', 'pipe', 'pipe'] })
  child.stdout.on('data', (chunk: Buffer) => {
    process.stdout.write(chunk)
    output += chunk
  })
  child.stderr.on('data', (chunk: Buffer) => {
    process.stderr.write(chunk)
    output += chunk
  })
  child.on('close', (status) => {
    const ok = status === 0 && passed(output)
    // A file edited during the run means it may not have measured the tree read before it.
    if (ok && tree && diskTree(cwd) === tree) {
      stamp(cwd, 'oracles', tree)
      console.log(`oracles: stamped tree ${tree.slice(0, 7)}, which the hook and deploy skip`)
    }
    process.exit(ok ? 0 : 1)
  })
}
