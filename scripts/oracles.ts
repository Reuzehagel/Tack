// pnpm oracles: oracle-gaps with the arguments given. oracle-gaps exits 0 whatever its gaps; this exits 0 only when
// its run ends with one `oracle-gaps: done completed, 0 gaps` line, not `0 gaps (provisional)` (an oracle file failed
// unmutated), and no test file failed at baseline. A full run (exactly the `oracles` script's
// arguments, nothing narrowing it) that ends with gaps judges them again with `--gaps-of` its output folder and
// `--no-store`: the evidence store files reach by mutant number, so mutants added to one file shift the numbers of every
// file after it and its reused reach reports gaps that aren't there (docs/oracles.md). Only the gaps that survive fail
// it. A full run that passes, by itself or on its rejudge, stamps the tree on disk (scripts/gate-stamp.ts), so the
// pre-commit hook and `pnpm run deploy` skip the full gap check on it.
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { diskTree, stamp } from './gate-stamp.ts'

export const passed = (output: string) => {
  const [done, ...others] = new Set(output.match(/^oracle-gaps: done.*$/gm)?.map((line) => line.trim()))
  // A test file failing with no mutant active is left out of the run, which then still ends with 0 gaps.
  const red = /^oracle-gaps: baseline fail /m.test(output)
  return others.length === 0 && !red && /^oracle-gaps: done completed, 0 gaps(,|$)/.test(done ?? '')
}

export const isFullRun = (script: string, args: string[]) => script.split(/\s+/).slice(2).join(' ') === args.join(' ')

// The gap count and output folder of a run that completed with gaps; null for one that passed, didn't complete, or
// is provisional (an oracle file failed unmutated, which a rejudge can't clear).
export const gapsOf = (output: string) => {
  const done = output.match(/^oracle-gaps: done completed, (\d+) gaps?, report (.+)$/m)
  return done && Number(done[1]) > 0 ? { count: Number(done[1]), dir: posix.dirname(done[2]!.trim()) } : null
}

const run = (args: string[]) =>
  new Promise<{ ok: boolean; output: string }>((resolve) => {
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
    child.on('close', (status) => resolve({ ok: status === 0 && passed(output), output }))
  })

if (import.meta.main && process.argv.includes('--owned')) {
  // The files the oracles own, which .claude/hooks/oracle-edit.mjs guards: the --source files, the oracle tests and models.
  const sources = process.argv.slice(2).flatMap((arg, i, all) => (all[i - 1] === '--source' ? arg.split(',') : []))
  const oracles = execFileSync('git', ['ls-files', '*.oracle.test.ts', '*.oracle.test.tsx', '*.oracle.model.ts'], { encoding: 'utf8' })
  console.log([...sources, ...oracles.split('\n').filter(Boolean)].join('\n'))
  process.exit(0)
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const cwd = process.cwd()
  const full = isFullRun(JSON.parse(readFileSync('package.json', 'utf8')).scripts.oracles, args)
  const tree = full ? diskTree(cwd) : null
  let { ok, output } = await run(args)
  const gaps = full && !ok ? gapsOf(output) : null
  if (gaps) {
    const reported = `${gaps.count} gap${gaps.count === 1 ? '' : 's'}`
    console.log(`oracles: ${reported}; judging them again without the evidence store, whose reuse can be wrong`)
    ;({ ok, output } = await run([...args, '--gaps-of', JSON.stringify(gaps.dir), '--no-store']))
    const left = gapsOf(output)?.count ?? (ok ? 0 : 'an unknown number (the rejudge did not complete)')
    console.log(`oracles: the full run reported ${reported}; ${left} survived judging without the evidence store`)
  }
  // A file edited during the run means it may not have measured the tree read before it.
  if (ok && tree) {
    if (diskTree(cwd) === tree) {
      stamp(cwd, 'oracles', tree)
      console.log(`oracles: stamped tree ${tree.slice(0, 7)}, which the hook and deploy skip`)
    } else {
      console.log('oracles: passed but not stamped: files changed during the run, so the hook will run the full check again')
    }
  }
  process.exit(ok ? 0 : 1)
}
