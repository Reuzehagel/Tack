import { expect, test } from 'vitest'
import { gapsOf, isFullRun, passed } from './oracles.ts'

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
  expect(passed('oracle-gaps: done completed, 0 gaps (provisional), report out/report.md\n')).toBe(false)
  expect(passed('oracle-gaps: done completed, 0 gaps (provisional)\n')).toBe(false)
  expect(passed(`oracle-gaps: baseline fail scripts/x.test.ts (ordinary): 1 of 1 test failed\n${done}\n`)).toBe(false)
  expect(passed(`${done}\noracle-gaps: done refused\n`)).toBe(false)
  expect(passed('oracle-gaps: done refused\n')).toBe(false)
  expect(passed('')).toBe(false)
})

test('a run that completed with gaps names its count and output folder for the rejudge', () => {
  const report = 'C:/Users/x/.oracle-gaps-ab/out/run-1/summary.md'
  expect(gapsOf(`oracle-gaps: gap x.ts:M3\noracle-gaps: done completed, 48 gaps, report ${report}\r\n`)).toEqual({
    count: 48,
    dir: 'C:/Users/x/.oracle-gaps-ab/out/run-1',
  })
  expect(gapsOf('oracle-gaps: done completed, 1 gap, report out/summary.md\n')).toEqual({ count: 1, dir: 'out' })
  expect(gapsOf('oracle-gaps: done completed, 0 gaps, report out/summary.md\n')).toBeNull()
  expect(gapsOf('oracle-gaps: done completed, 3 gaps (provisional), report out/summary.md\n')).toBeNull()
  expect(gapsOf('oracle-gaps: done refused\n')).toBeNull()
  expect(gapsOf('')).toBeNull()
})
