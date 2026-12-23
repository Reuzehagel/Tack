// pnpm deploy:hold "<reason>" / pnpm deploy:release: stops every session and machine from deploying tack.utilo.dev, and
// lets them again. The hold is an annotated tag on origin, `deploy-hold`, with the reason as its message, so it's read
// there each time and never from a checkout's own tags. scripts/cloudflare.ts asks before it changes anything.
import { execFileSync } from 'node:child_process'
import { argText } from './prompt.ts'

const REF = 'refs/tags/deploy-hold'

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

if (import.meta.main) {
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
