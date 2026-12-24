// pnpm deploy:hold "<reason>" / pnpm deploy:release: stops every session and machine from deploying tack.utilo.dev, and
// lets them again. The hold is an annotated tag on origin, `deploy-hold`, with the reason as its message, so it's read
// there each time and never from a checkout's own tags. scripts/cloudflare.ts asks before it changes anything.
// Where the last deploy left off lives on origin too, for the machine that deploys next (TCK-320): the `deployed` tag,
// and refs/deploy/commented, here refs/commented, up to where the issues were told (scripts/worker-deploy-comments.ts).
import { execFileSync } from 'node:child_process'
import { prepareMachine } from './machine.ts'
import { argText } from './prompt.ts'

const REF = 'refs/tags/deploy-hold'
const DEPLOYED = 'refs/tags/deployed'
const COMMENTED = 'refs/commented'
// A push takes no ref right under refs/.
const ORIGIN_COMMENTED = 'refs/deploy/commented'

export type Hold = { reason: string; by: string }

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

// The hold on origin, or null. Throws when origin can't be asked, so a deploy never takes silence for a yes.
export function readHold(cwd = process.cwd()): Hold | null {
  const [sha] = git(cwd, 'ls-remote', 'origin', REF).split('\t')
  if (!sha) return null
  git(cwd, 'fetch', '--quiet', '--no-tags', 'origin', REF)
  const [header = '', ...message] = git(cwd, 'cat-file', 'tag', sha).split('\n\n')
  const by = header.split('\n').find((line) => line.startsWith('tagger ')) ?? ''
  return { reason: message.join('\n\n'), by: by.slice('tagger '.length).split(' <')[0]! }
}

// Refuses to replace a hold: its reason is someone's, and lifting it is a decision of its own.
export function placeHold(reason: string, cwd = process.cwd()) {
  const held = readHold(cwd)
  if (held) throw new Error(`Already held by ${held.by}: ${held.reason}`)
  const object = execFileSync('git', ['mktag'], {
    cwd,
    encoding: 'utf8',
    input: `object ${git(cwd, 'rev-parse', 'HEAD')}\ntype commit\ntag deploy-hold\ntagger ${git(cwd, 'var', 'GIT_COMMITTER_IDENT')}\n\n${reason}\n`,
  }).trim()
  // Without force, so of two sessions holding at once the second is refused.
  git(cwd, 'push', '--quiet', 'origin', `${object}:${REF}`)
}

export function releaseHold(cwd = process.cwd()): Hold | null {
  const held = readHold(cwd)
  if (held) git(cwd, 'push', '--quiet', 'origin', `:${REF}`)
  return held
}

// What a refused deploy says: who holds it and why, and the commits that wait.
export function refusal(hold: Hold, cwd = process.cwd()) {
  let waiting = ''
  try {
    waiting = git(cwd, 'log', '--oneline', 'deployed..HEAD')
  } catch {
    // No `deployed` tag in this checkout: the reason is enough.
  }
  return [
    `Deploy refused: held by ${hold.by}: ${hold.reason}`,
    ...(waiting ? [`Waiting to ship:\n${waiting}`] : []),
    'When Nick says to ship: pnpm deploy:release, then deploy again.',
  ].join('\n')
}

// Takes both markers from origin over this checkout's own, which are old when another machine deployed last, and
// refuses a checkout without the commit that is live: deploying it would take tack.utilo.dev back.
export function catchUp(cwd = process.cwd()) {
  // Patterns, since naming a ref origin doesn't have is an error; no pruning, which would delete ours for the same reason.
  git(
    cwd,
    'fetch',
    '--quiet',
    '--no-tags',
    '--no-prune',
    '--no-prune-tags',
    'origin',
    `+${DEPLOYED}*:${DEPLOYED}*`,
    `+${ORIGIN_COMMENTED}*:${COMMENTED}*`,
  )
  if (!git(cwd, 'for-each-ref', DEPLOYED)) return
  if (git(cwd, 'rev-list', '--max-count=1', DEPLOYED, '^HEAD')) {
    const live = git(cwd, 'log', '-1', '--format=%h %s', DEPLOYED)
    throw new Error(`Deploy refused: this checkout is older than what's live (${live}).\ngit merge --ff-only origin/main, then deploy again.`)
  }
}

// The issues are told up to the `deployed` tag, here and for the next machine.
export function markCommented(cwd = process.cwd()) {
  git(cwd, 'update-ref', COMMENTED, DEPLOYED)
  git(cwd, 'push', '--quiet', '--force', 'origin', `${COMMENTED}:${ORIGIN_COMMENTED}`)
}

if (import.meta.main) {
  prepareMachine()
  const [command, ...rest] = process.argv.slice(2)
  try {
    if (command === 'hold') {
      const reason = argText(rest)
      if (!reason) throw new Error('usage: pnpm deploy:hold "<reason>"')
      placeHold(reason)
      console.log(`Deploys are held: ${reason}`)
    } else if (command === 'release') {
      const held = releaseHold()
      console.log(held ? `Released the hold by ${held.by}: ${held.reason}` : 'Nothing was held.')
    } else throw new Error('usage: node scripts/deploy-hold.ts hold "<reason>" | release')
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}
