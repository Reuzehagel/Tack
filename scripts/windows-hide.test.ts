// A detached process has no console on Windows, so every program it starts without windowsHide gets a console window
// of its own: the gh.exe windows that opened on each push (TCK-132). In a script that starts one, every process call
// sets windowsHide.
// shortcut: reads only the script's own calls, not those in modules it imports; widen it if a detached copy calls one.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const dir = fileURLToPath(new URL('.', import.meta.url))

// Each call's text from its name to its closing parenthesis.
export function processCalls(source: string) {
  const calls: string[] = []
  for (const match of source.matchAll(/\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync|fork)\(/g)) {
    let depth = 0
    let end = match.index
    for (; end < source.length; end++) {
      if (source[end] === '(') depth++
      else if (source[end] === ')' && --depth === 0) break
    }
    calls.push(source.slice(match.index, end + 1))
  }
  return calls
}

test('processCalls reads each call whole, nested parentheses included', () => {
  expect(processCalls("spawn('gh', [f(x)], { windowsHide: true }); execFileSync('git', ['a'])")).toEqual([
    "spawn('gh', [f(x)], { windowsHide: true })",
    "execFileSync('git', ['a'])",
  ])
})

test('a script that starts a detached process hides every window it could open', () => {
  const unhidden = readdirSync(dir)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .flatMap((name) => {
      const source = readFileSync(join(dir, name), 'utf8')
      if (!/detached:\s*true/.test(source)) return []
      return processCalls(source)
        .filter((call) => !call.includes('windowsHide'))
        .map((call) => `${name}: ${call.slice(0, 80)}`)
    })
  expect(unhidden).toEqual([])
})
