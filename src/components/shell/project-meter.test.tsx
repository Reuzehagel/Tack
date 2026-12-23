// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import type { Issue, Project } from '@/data/issues'
import { setShowProgress } from '@/data/progress-setting'
import ProjectMeter from './project-meter'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const project: Project = { id: 1, name: 'Website', key: 'WEB', archived: false, formerKeys: [] }
const issues = [{ projectId: 1, status: 'done' }] as Issue[]
const meters = () => screen.queryAllByRole('meter').length

test('with nothing saved the bars show, and the setting hides and shows every one at once', () => {
  render(
    <>
      <ProjectMeter project={project} issues={issues} />
      <ProjectMeter project={project} issues={issues} showDetail />
    </>,
  )
  expect(meters()).toBe(2)
  act(() => setShowProgress(false))
  expect(meters()).toBe(0)
  act(() => setShowProgress(true))
  expect(meters()).toBe(2)
})

test('a saved choice holds on the next visit', () => {
  setShowProgress(false)
  render(<ProjectMeter project={project} issues={issues} />)
  expect(meters()).toBe(0)
})

test('a change in another tab shows here', () => {
  render(<ProjectMeter project={project} issues={issues} />)
  localStorage.setItem('tack-project-progress', 'off')
  act(() => void window.dispatchEvent(new StorageEvent('storage', { key: 'tack-project-progress' })))
  expect(meters()).toBe(0)
})
