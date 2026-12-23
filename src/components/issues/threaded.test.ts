import { describe, expect, it } from 'vitest'
import type { Issue } from '@/data/issues'
import { subIssueCounts, threaded } from './threaded'

const issue = (number: number, parentNumber: number | null = null, status: Issue['status'] = 'todo') => ({ number, parentNumber, status }) as Issue
// Each row as its number, then a | for a level whose line runs on below it and a space for one that ends.
const rows = (issues: Issue[]) => threaded(issues).map(({ issue, rails }) => `${issue.number}${rails.map((more) => (more ? '|' : ' ')).join('')}`)

describe('threaded', () => {
  it('puts each sub-issue under its parent, siblings in the list order, with the lines that run on', () => {
    expect(rows([issue(3, 1), issue(1), issue(2), issue(4, 3), issue(5, 1)])).toEqual(['1', '3|', '4| ', '5 ', '2'])
  })

  it('leaves a sub-issue whose parent is not in the list where it is', () => {
    expect(rows([issue(2, 9), issue(1)])).toEqual(['2', '1'])
  })

  it('folds the levels past the third into it, and all of them into one for a narrow list', () => {
    const chain = [issue(1), issue(2, 1), issue(3, 2), issue(4, 3), issue(5, 4), issue(6, 5), issue(7, 1)]
    expect(rows(chain)).toEqual(['1', '2|', '3| ', '4| |', '5| |', '6|  ', '7 '])
    expect(threaded(chain).map((row) => row.narrowRails)).toEqual([[], [true], [true], [true], [true], [true], [false]])
  })

  it('still shows issues whose parents loop', () => {
    expect(rows([issue(1, 2), issue(2, 1)])).toEqual(['1', '2 '])
  })
})

it('subIssueCounts counts each parent’s sub-issues and the finished ones', () => {
  const counts = subIssueCounts([issue(1), issue(2, 1, 'done'), issue(3, 1, 'canceled'), issue(4, 1), issue(5, 4)])
  expect(Object.fromEntries(counts)).toEqual({ 1: { finished: 2, total: 3 }, 4: { finished: 0, total: 1 } })
})
