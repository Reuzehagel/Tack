import { expect, test } from 'vitest'
import { Refused, awaitCi, ciState, held, land, pick, type Pr, verdict } from './merge.ts'

const pr = (number: string): Pr => ({ number, headRefOid: `head${number}`, title: number, url: `https://github.com/o/r/pull/${number}` })
const [a, b, c] = [pr('1'), pr('2'), pr('3')]
const names = (prs: Pr[]) => prs.map((p) => p.number).join('+')
const treesOf = (stack: Pr[]) => stack.map((_, i) => `tree:${names(stack.slice(0, i + 1))}`)

test('a PR whose issue has an open blocking question is held, with the question named; the rest are not', () => {
  const pulls = [a, b, c].map((p, i) => ({ url: p.url, issues: [i + 10] }))
  const question = (issueNumber: number, blocking: boolean) => ({ issueNumber, key: `TCK-${issueNumber}`, body: 'Which one?\nmore', blocking })
  // b's issue has a blocking question, c's one that doesn't block; another repository's #2 is not b.
  const other = { url: 'https://github.com/o/other/pull/2', issues: [10] }
  expect(held([a, b, c], [other, ...pulls], [question(11, true), question(12, false)])).toEqual([
    { pr: b, problem: '#2 waits on an answer in Tack: TCK-11 "Which one?"' },
  ])
  expect(held([a], [], [question(10, true)])).toEqual([])
})

test('required checks read as passed, still running or failed, and a failure wins', () => {
  const check = (name: string, bucket: string) => ({ name, bucket })
  expect(ciState([check('check', 'pass'), check('oracles', 'skipping')], true)).toBeNull()
  expect(ciState([check('check', 'pass'), check('oracles', 'pending')], true)).toEqual({ running: 'oracles' })
  expect(ciState([check('check', 'fail'), check('oracles', 'pending')], true)).toEqual({ failed: 'check' })
  // None listed: just pushed when GitHub blocks the merge, else the repository requires none.
  expect(ciState([], true)).toEqual({ running: 'not started' })
  expect(ciState([], false)).toBeNull()
})

test('the merge waits for running checks, and leaves out a PR that fails or never finishes', async () => {
  const states: Record<string, ReturnType<typeof ciState>[]> = {
    1: [{ running: 'check' }, { running: 'check' }, null],
    2: [{ running: 'check' }, { failed: 'check' }],
    3: [{ running: 'oracles' }, { running: 'oracles' }, { running: 'oracles' }],
  }
  let slept = 0
  const ops = { log: () => {}, sleep: async () => slept++, state: (p: Pr) => states[p.number]!.shift()! }
  expect((await awaitCi([a, b, c], 3, ops)).map(({ pr, problem }) => [pr.number, problem])).toEqual([
    ['2', '#2 fails on GitHub: check'],
    ['3', '#3 still waits for GitHub: oracles. Run this again once it passes'],
  ])
  expect(slept).toBe(2)
})

// A check that fails any stack holding one of the bad PRs, and records the stacks it was given.
const checker = (...bad: Pr[]) => {
  const checked: string[] = []
  const check = (stack: Pr[]) => {
    checked.push(names(stack))
    const broken = stack.find((p) => bad.includes(p))
    return broken ? { ok: false as const, problem: `#${broken.number} fails` } : { ok: true as const, trees: treesOf(stack) }
  }
  return { check, checked }
}

test('a stack that passes is checked once and merged whole', () => {
  const { check, checked } = checker()
  expect(pick([a, b, c], check, () => {})).toEqual({ passed: [a, b, c], trees: treesOf([a, b, c]), failed: [] })
  expect(checked).toEqual(['1+2+3'])
})

test('a stack that fails is checked one at a time, each on the ones that passed before it', () => {
  const { check, checked } = checker(b)
  const picked = pick([a, b, c], check, () => {})
  expect(checked).toEqual(['1+2+3', '1', '1+2', '1+3'])
  expect(picked).toEqual({ passed: [a, c], trees: treesOf([a, c]), failed: [{ pr: b, problem: '#2 fails' }] })
})

test('one PR that fails is checked once', () => {
  const { check, checked } = checker(a)
  expect(pick([a], check, () => {})).toEqual({ passed: [], trees: [], failed: [{ pr: a, problem: '#1 fails' }] })
  expect(checked).toEqual(['1'])
})

// GitHub as the land ops see it: each merge squashes onto the main of the moment. Someone else pushes x just before the
// merge of `pushedBefore`, too late for the guard; `trees` overrides the tree a merge leaves.
const github = (pushedBefore = '', trees: Record<string, string> = {}) => {
  let main = 'm0'
  const merged: string[] = []
  const ops = {
    log: () => {},
    mainSha: () => main,
    merge: (p: Pr) => {
      if (p.number === pushedBefore) main = 'x'
      merged.push(p.number)
      const parent = main
      main = `m${merged.length}`
      return { sha: main, parent, tree: trees[p.number] ?? `tree:${merged.join('+')}` }
    },
  }
  return { ops, merged, push: (sha: string) => (main = sha) }
}

test('main moving by this run’s own merges is accepted, and only those', () => {
  const { ops, merged } = github()
  expect(land([a, b, c], treesOf([a, b, c]), 'm0', ops)).toBeNull()
  expect(merged).toEqual(['1', '2', '3'])
})

test('main moved before the first merge: nothing is merged', () => {
  const { ops, merged, push } = github()
  push('x')
  expect(land([a, b], treesOf([a, b]), 'm0', ops)).toMatch(/main moved to x.*#1 #2 not merged/)
  expect(merged).toEqual([])
})

test('a commit pushed between two merges stops the rest', () => {
  const { ops, merged } = github()
  const realMerge = ops.merge
  ops.merge = (p) => {
    const landed = realMerge(p)
    if (p.number === '1') ops.mainSha = () => 'x'
    return landed
  }
  expect(land([a, b, c], treesOf([a, b, c]), 'm0', ops)).toMatch(/main moved to x.*#2 #3 not merged/)
  expect(merged).toEqual(['1'])
})

test('a merge GitHub made onto a main this run didn’t check stops the rest', () => {
  const { ops, merged } = github('2')
  expect(land([a, b, c], treesOf([a, b, c]), 'm0', ops)).toMatch(/#2 landed on x.*#3 not merged/)
  expect(merged).toEqual(['1', '2'])
})

test('a tree on main other than the one checked stops the rest and says deploy will check', () => {
  const { ops, merged } = github('', { '2': 'other' })
  expect(land([a, b, c], treesOf([a, b, c]), 'm0', ops)).toMatch(/after #2 isn't the one checked.*deploy won't skip.*#3 not merged/)
  expect(merged).toEqual(['1', '2'])
  const last = github('', { '3': 'other' })
  expect(land([a, b, c], treesOf([a, b, c]), 'm0', last.ops)).toMatch(/after #3 isn't the one checked/)
})

test('a merge that breaks off says what landed before it and what to look up', () => {
  const { ops } = github()
  const realMerge = ops.merge
  ops.merge = (p) => {
    if (p.number === '2') throw new Error('gh: HTTP 502')
    return realMerge(p)
  }
  expect(land([a, b, c], treesOf([a, b, c]), 'm0', ops)).toMatch(/merging #2 broke off: gh: HTTP 502\nmerged before that: #1; .*#2 #3 landed/)
})

test('the last line is the verdict, on one line, whether it merged, refused or crashed', async () => {
  const printed: unknown[] = []
  const end = (merge: () => Promise<string>) => verdict(merge, (error) => printed.push(error))
  expect(await end(async () => 'done abc1234')).toEqual({ line: 'merge: done abc1234', code: 0 })
  expect(await end(() => Promise.reject(new Refused('#1 is a draft')))).toEqual({ line: 'merge: FAILED: #1 is a draft', code: 1 })
  expect(printed).toEqual([])
  const crash = new TypeError('no\n  such thing\n')
  expect(await end(() => Promise.reject(crash))).toEqual({ line: 'merge: FAILED: no; such thing', code: 1 })
  expect(printed).toEqual([crash])
})
