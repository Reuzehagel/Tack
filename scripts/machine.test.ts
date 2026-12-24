import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { gitShFolder, ownerOf } from './machine.ts'

test("sh is found from git's own folder, wherever git is installed", () => {
  const git = resolve('/Tools/Git')
  const exists = (path: string) => path === join(git, 'bin', 'sh.exe')
  expect(gitShFolder(join(git, 'ucrt64', 'libexec', 'git-core'), exists)).toBe(join(git, 'bin'))
  expect(gitShFolder(resolve('/Other/libexec/git-core'), exists)).toBeUndefined()
  expect(gitShFolder('', exists)).toBeUndefined()
})

test("the owner is read from a GitHub remote's address, https or ssh", () => {
  expect(ownerOf('https://github.com/Reuzehagel/Tack.git')).toBe('Reuzehagel')
  expect(ownerOf('git@github.com:Reuzehagel/Tack.git')).toBe('Reuzehagel')
  expect(ownerOf('https://gitlab.com/someone/tack.git')).toBeUndefined()
})
