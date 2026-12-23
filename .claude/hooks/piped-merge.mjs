// PreToolUse hook: refuses `pnpm merge` and `pnpm run deploy` in a pipe. A pipe answers with its last command's exit
// code, so `pnpm merge 81 | tail` reads as a success when the merge failed (TCK-308). It reads the command as the shell
// does, so one that only mentions the words, in quotes, a heredoc, a comment or another command's arguments, goes through.
// shortcut: a whole loop or `if` piped on, and a script handed to another shell (`bash -c "…"`), go through too.
import { readFileSync } from 'node:fs'

// Words before a command that aren't the command: shell keywords, wrappers and `NAME=value`.
const before = /^(if|then|elif|else|while|until|do|!|time|command|exec|env|nohup|gsudo|\w+=.*)$/s
// pnpm's own flags that take the next word.
const takesValue = /^(-C|--dir|-F|--filter)$/

// Whether a command, as its words, is `pnpm merge` or `pnpm run deploy` (bare `pnpm deploy` is pnpm's own).
function isTarget(words) {
  let i = 0
  while (i < words.length && before.test(words[i])) i++
  if (words[i] === 'timeout') {
    i++
    while (/^(-|\d)/.test(words[i] ?? '')) i++
  }
  const program = (words[i++] ?? '').replace(/^.*[\\/]/, '').replace(/\.(exe|cmd)$/, '')
  if (program === 'node') return /(^|[\\/])scripts[\\/]merge\.ts$/.test(words.slice(i).find((word) => !word.startsWith('-')) ?? '')
  if (program !== 'pnpm') return false
  let ran = false
  for (; i < words.length; i++) {
    if (takesValue.test(words[i])) i++
    else if (!ran && /^run(-script)?$/.test(words[i])) ran = true
    else if (!words[i].startsWith('-')) return words[i] === 'merge' || (ran && words[i] === 'deploy')
  }
  return false
}

// Whether `command` pipes one of the two into something else. In last place (`echo y | pnpm merge 81`) its own exit
// code counts, so that's fine.
export function hidesExit(command, powershell = false) {
  let i = 0
  let piped = false
  const heredocs = []
  const escape = powershell ? '`' : '\\'

  // Skips the heredocs whose bodies start here, just after a line break.
  const skipHeredocs = () => {
    for (const { end, tabs } of heredocs.splice(0)) {
      while (i < command.length) {
        const stop = command.indexOf('\n', i) === -1 ? command.length : command.indexOf('\n', i)
        const line = command.slice(i, stop).replace(/\r$/, '')
        i = stop + 1
        if ((tabs ? line.replace(/^\t+/, '') : line) === end) break
      }
    }
  }

  // Reads a quoted text from just after its opening quote and answers it; a $(…) in double quotes is commands.
  const quoted = (quote, escapes) => {
    let text = ''
    while (i < command.length && command[i] !== quote) {
      if (escapes && command[i] === escape) i++
      else if (quote === '"' && command.startsWith('$(', i)) {
        i += 2
        list(')')
        continue
      }
      text += command[i++] ?? ''
    }
    i++
    return text
  }

  // Reads commands up to `close` (or the end) and answers whether one of the two is among them.
  function list(close) {
    let words = []
    let word = null
    let group = false // this stage of the pipe is a (…) or {…} holding one of the two
    let any = false
    const endWord = () => {
      if (word !== null) words.push(word)
      word = null
    }
    const endStage = () => {
      endWord()
      const hit = group || isTarget(words)
      any ||= hit
      words = []
      group = false
      return hit
    }
    while (i < command.length) {
      const char = command[i]
      if (powershell && /^@['"]\r?\n/.test(command.slice(i, i + 4))) {
        const end = command.indexOf(`\n${command[i + 1]}@`, i + 2)
        word = (word ?? '') + 'text'
        i = end === -1 ? command.length : end + 3
      } else if (char === escape) {
        if (!/[\r\n]/.test(command[i + 1] ?? '\n')) word = (word ?? '') + command[i + 1]
        i += command[i + 1] === '\r' ? 3 : 2
      } else if (char === "'" || char === '"') {
        i++
        word = (word ?? '') + quoted(char, char === '"' || (!powershell && word?.endsWith('$')))
      } else if (char === '#' && word === null) {
        while (i < command.length && command[i] !== '\n') i++
      } else if (!powershell && command.startsWith('<<', i) && command[i + 2] !== '<' && command[i - 1] !== '<') {
        endWord()
        const [all, dash, , end] = command.slice(i).match(/^<<(-?)[ \t]*(['"\\]?)([\w.-]+)['"]?/) ?? ['<<']
        if (end) heredocs.push({ end, tabs: dash === '-' })
        i += all.length
      } else if (char === '(') {
        i++
        endWord()
        if (list(')')) group = true
      } else if (char === '{' && word === null && words.length === 0 && /\s/.test(command[i + 1] ?? '')) {
        i++
        if (list('}')) group = true
      } else if (char === close && (char === ')' || (word === null && words.length === 0))) {
        i++
        endStage()
        return any
      } else if (char === '>' || char === '<') {
        endWord()
        i++
        // `2>&1`, `>|file`: not a separator, not a pipe.
        if (/[&|]/.test(command[i] ?? '')) i++
      } else if (char === '&' && command[i + 1] === '>') {
        i++
      } else if (char === '|' && command[i + 1] !== '|') {
        i += command[i + 1] === '&' ? 2 : 1
        if (endStage()) piped = true
      } else if (/[;&|\n]/.test(char)) {
        i += command[i + 1] === char && char !== '\n' ? 2 : 1
        // PowerShell's `& pnpm merge` calls it.
        endStage()
        if (char === '\n') skipHeredocs()
      } else if (/\s/.test(char)) {
        i++
        endWord()
      } else {
        word = (word ?? '') + char
        i++
      }
    }
    endStage()
    return any
  }

  list('')
  return piped
}

if (import.meta.main) {
  const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
  const command = String(input.tool_input?.command ?? '')
  if (/merge|deploy/.test(command) && hidesExit(command, input.tool_name === 'PowerShell')) {
    process.stderr.write(
      'Refused: in a pipe, a failed `pnpm merge` or `pnpm run deploy` exits 0. Run it on its own, with no `| tail` or the like, and read its exit code and last line: `merge: done <sha>` or `deploy: live <sha>`; anything else is a failure.\n',
    )
    process.exit(2)
  }
}
