// Pre-commit: a migration this commit adds must take a number no other branch uses and that is higher than every one
// on main, so parallel branches (each in its own worktree) never collide when they merge. Reads every local branch and
// every origin branch, after a quiet fetch. Prints the next free number when it refuses; `pnpm db:next` (--next) prints
// it alone, counting the files in migrations/ on disk too. A migration staged as added
// that main or the branch being merged in (a merge of main) already holds, byte for byte, is theirs, not this commit's.
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const lines = (text: string) => text.split('\n').filter(Boolean)
const number = (file: string) => Number(/(\d{4})_[^/]*\.sql$/.exec(file)?.[1] ?? NaN)
const blob = (spec: string) => {
  try {
    return git('rev-parse', '--verify', '--quiet', spec)
  } catch {
    return '' // no such ref or file
  }
}
const theirs = (file: string) => ['origin/main', 'MERGE_HEAD'].some((ref) => blob(`${ref}:${file}`) === blob(`:${file}`))

const added = lines(git('diff', '--cached', '--name-only', '--diff-filter=A', '--', 'migrations/')).filter(
  (file) => !Number.isNaN(number(file)) && !theirs(file),
)
const asked = process.argv.includes('--next')
if (added.length === 0 && !asked) process.exit(0)

try {
  git('fetch', '--quiet', 'origin')
} catch {
  // Offline: the branches as last fetched.
}
const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
const refs = lines(git('for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/remotes/origin')).filter(
  (ref) => ref !== branch && ref !== `origin/${branch}` && ref !== 'origin' && ref !== 'origin/HEAD',
)
const elsewhere = new Map<number, string>() // number → "file on ref"
for (const ref of refs) {
  for (const file of lines(git('ls-tree', '--name-only', ref, 'migrations/'))) {
    if (!Number.isNaN(number(file))) elsewhere.set(number(file), `${file} on ${ref}`)
  }
}
const highestOnMain = Math.max(
  0,
  ...lines(git('ls-tree', '--name-only', 'origin/main', 'migrations/'))
    .map(number)
    .filter((n) => !Number.isNaN(n)),
)
const onDisk = asked
  ? readdirSync('migrations')
      .map(number)
      .filter((n) => !Number.isNaN(n))
  : []
const next = String(Math.max(highestOnMain, ...elsewhere.keys(), ...added.map(number), ...onDisk) + 1).padStart(4, '0')
if (asked) {
  console.log(next)
  process.exit(0)
}

const problems = added.flatMap((file) => {
  const taken = elsewhere.get(number(file))
  if (taken && !taken.startsWith(`${file} `)) return [`${file}: ${number(file)} is taken by ${taken}`]
  if (number(file) <= highestOnMain) return [`${file}: main already reaches ${highestOnMain}`]
  return []
})
if (problems.length > 0) {
  console.log(`Migration numbers collide:\n${problems.join('\n')}\nRename to the next free number, ${next}.`)
  process.exit(1)
}
