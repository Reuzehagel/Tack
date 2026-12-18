import { expect, test } from 'vitest'
import { isFullRun, passed } from './oracles.ts'

const script = 'node scripts/oracles.ts --package . --source a.ts,b.ts --audit-reuse 0.1'

test('only the script with its own arguments is a full run', () => {
  expect(isFullRun(script, ['--package', '.', '--source', 'a.ts,b.ts', '--audit-reuse', '0.1'])).toBe(true)
  expect(isFullRun(script, ['--package', '.', '--source', 'a.ts,b.ts', '--audit-reuse', '0.1', '--diff-base', 'HEAD'])).toBe(false)
  expect(isFullRun(script, ['--package', '.', '--source', 'a.ts', '--audit-reuse', '0.1'])).toBe(false)
})

test('a run passes on one done line that says completed with 0 gaps', () => {
  const done = 'oracle-gaps: done completed, 0 gaps, report out/report.md'
  expect(passed(`oracle-gaps: baseline all 3 oracle files pass\n${done}\n`)).toBe(true)
  expect(passed(`${done}\r\n${done}\n`)).toBe(true)
  expect(passed('oracle-gaps: done completed, 10 gaps, report out/report.md\n')).toBe(false)
  expect(passed(`${done}\noracle-gaps: done refused\n`)).toBe(false)
  expect(passed('oracle-gaps: done refused\n')).toBe(false)
  expect(passed('')).toBe(false)
})
