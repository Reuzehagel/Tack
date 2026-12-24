// PreToolUse hook: the first change of an oracle-owned file in a session (one of `sources` or a match of
// `laws` in scripts/oracles.json; `pnpm oracles --owned` lists them), by Edit or Write or by a Bash command that writes
// it (sed -i, a redirect, tee, mv, cp), is refused once with a pointer to docs/oracles.md, unless the session's
// transcript shows the whole doc read already.
// A Bash command is judged by each simple command in it, so an owned file that only another one reads, or that is only
// named in quoted text or a heredoc, goes through. Where it can't be told whether one is written, the command is refused.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix, relative, resolve } from 'node:path'

// Stands in a word for what only the shell knows: a variable, a glob, a $(…).
const ANY = '\0'

// The simple commands in a Bash command, with those inside $(…), backticks and (…). Each has its `words` with the
// quotes taken off, the `targets` it redirects output to, and `data`, its heredocs and here-strings. Throws on what it
// can't read.
function simpleCommands(text, found = []) {
  let i = 0
  const heredocs = []
  const unclear = () => {
    throw new Error('unclear')
  }

  const backticks = () => {
    let inner = ''
    for (i++; text[i] !== '`'; i++) {
      if (i >= text.length) unclear()
      if (text[i] === '\\' && /[`$\\]/.test(text[i + 1] ?? '')) i++
      inner += text[i]
    }
    i++
    simpleCommands(inner, found)
    return ANY
  }

  // Reads the $… at `i`; a lone $ stands for itself.
  const dollar = () => {
    if (text.startsWith('$(', i)) {
      i += 2
      list(')')
      return ANY
    }
    const [name] = text.slice(i).match(/^\$(\{[^{}'"`$\\]*\}|\w+|[@*#?$!-])/) ?? ['$']
    if (name === '$' && text[i + 1] === '{') unclear()
    i += name.length
    return name === '$' ? name : ANY
  }

  // Reads from just after an opening quote, past the closing one; with no quote, a heredoc's text to its end.
  const quoted = (quote, escapes = quote !== "'") => {
    let word = ''
    while (quote ? text[i] !== quote : i < text.length) {
      if (i >= text.length) unclear()
      if (quote !== "'" && text[i] === '$') word += dollar()
      else if (quote !== "'" && text[i] === '`') word += backticks()
      else {
        if (escapes && text[i] === '\\' && (quote === "'" || /[$`"\\]/.test(text[i + 1] ?? ''))) i++
        word += text[i++] ?? ''
      }
    }
    i++
    return word
  }

  // Reads the heredocs whose bodies start here, just after a line break. An unquoted end leaves the $(…) in it to run.
  const readHeredocs = () => {
    for (const { command, end, tabs, runs } of heredocs.splice(0)) {
      let body = ''
      for (;;) {
        if (i >= text.length) unclear()
        const stop = text.indexOf('\n', i) === -1 ? text.length : text.indexOf('\n', i)
        const line = text.slice(i, stop).replace(/\r$/, '')
        i = stop + 1
        if ((tabs ? line.replace(/^\t+/, '') : line) === end) break
        body += `${line}\n`
      }
      if (runs) {
        const outer = [text, i]
        ;[text, i] = [body, 0]
        body = quoted('')
        ;[text, i] = outer
      }
      command.data += body
    }
  }

  // Reads commands up to `close`, or the end.
  function list(close) {
    const empty = () => ({ words: [], targets: [], data: '' })
    let command = empty()
    let word = null
    let into = 'words' // where the word being read goes: a redirect's file is not an argument
    const endWord = () => {
      if (word === null) return
      if (into === 'data') command.data += `${word}\n`
      else if (into !== 'input') command[into].push(word)
      word = null
      into = 'words'
    }
    const endCommand = () => {
      endWord()
      if (into !== 'words') unclear()
      if (command.words.length > 0 || command.targets.length > 0) found.push(command)
      command = empty()
    }
    while (i < text.length) {
      const char = text[i]
      const rest = text.slice(i, i + 300)
      const pattern = rest.match(/^([*?]|\[[^\]\s]+\]|\{[^\s{}]*\})/)
      if (char === '\\') {
        const lineBreak = rest.match(/^\\\r?\n/)
        if (!lineBreak) word = (word ?? '') + (text[i + 1] ?? '')
        i += lineBreak ? lineBreak[0].length : 2
      } else if (char === "'" || char === '"') {
        i++
        word = (word ?? '') + quoted(char)
      } else if (/^\$['"]/.test(rest)) {
        i += 2
        word = (word ?? '') + quoted(rest[1], true)
      } else if (char === '$') {
        word = (word ?? '') + dollar()
      } else if (char === '`') {
        word = (word ?? '') + backticks()
      } else if (char === '#' && word === null) {
        while (i < text.length && text[i] !== '\n') i++
      } else if (/^[<>]\(/.test(rest)) {
        i += 2
        list(')')
        word = (word ?? '') + ANY
      } else if (/^<<(?!<)/.test(rest)) {
        endWord()
        const [all, dash, single, double, bare] =
          rest.match(/^<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|(\\?[\w.-]+))(?=[\s;|&<>)]|$)/) ?? unclear()
        const end = single ?? double ?? bare.replace('\\', '')
        heredocs.push({ command, end, tabs: dash === '-', runs: end === bare })
        i += all.length
      } else if (/^([<>]|&>)/.test(rest)) {
        if (/^\d+$/.test(word ?? '')) word = null // the 2 of `2>`
        endWord()
        const [operator] = rest.match(/^(<<<|<>|<&|<|&>>?|>>|>\||>&|>)/)
        i += operator.length
        const copied = operator.endsWith('&') && text.slice(i).match(/^\s*(\d+-?|-)(?=[\s;|&<>)]|$)/)
        if (copied) i += copied[0].length
        else into = operator === '<<<' ? 'data' : /^<&?$/.test(operator) ? 'input' : 'targets'
      } else if (char === '(') {
        // `f() {` defines a function; any other bracket inside a word is a pattern or an array.
        if (word !== null && !/^\(\s*\)/.test(rest)) unclear()
        i++
        endCommand()
        list(')')
      } else if (char === ')') {
        // In a $(…), the bracket of a `case` pattern looks like its end.
        if (close && command.words[0] === 'case') unclear()
        i++
        endCommand()
        if (close) return
      } else if (/[;&|\n]/.test(char)) {
        i++
        endCommand()
        if (char === '\n') readHeredocs()
      } else if (/\s/.test(char)) {
        i++
        endWord()
      } else if (pattern) {
        i += pattern[0].length
        word = (word ?? '') + ANY
      } else {
        if (/^\{\S/.test(rest)) unclear()
        word = (word ?? '') + char
        i++
      }
    }
    if (close || heredocs.length > 0) unclear()
    endCommand()
  }

  list('')
  return found
}

const base = (path) => path.replace(/^.*[\\/]/, '').replace(/\.exe$/, '')

// Whether `word` can be the file `path`: as far as both go, their last folders and names are the same. That covers an
// absolute path and one from inside a folder (`cd worker && sed -i … github.ts`).
const canBe = (word, path) => {
  const parts = posix
    .normalize(word.replaceAll('\\', '/'))
    .replace(/^(\.\.\/)+|^\//, '')
    .toLowerCase()
    .split('/')
    .reverse()
  for (const [n, name] of path.toLowerCase().split('/').reverse().entries()) {
    if (n === parts.length) return true
    // A variable can hold folders too, so nothing before it says more.
    if (parts[n].includes(ANY)) return name.endsWith(parts[n].slice(parts[n].lastIndexOf(ANY) + 1))
    if (parts[n] !== name) return false
  }
  return true
}

// Words before a command that aren't the command: shell keywords, wrappers and `NAME=value`.
const before = /^(if|then|elif|else|while|until|do|done|fi|esac|!|\{|\}|time|command|exec|env|nohup|sudo|gsudo|\w+=.*)$/s
// What runs commands from its arguments or its input: these as any word, and those only as the command itself.
const shells = /^((ba|z|da|k)?sh|pwsh|powershell|--exec)$/
const runners = /^(eval|source|\.|alias|trap|cmd|ssh|su|wsl|watch)$/
const interpreters = /^(node|deno|bun|tsx|python[\d.]*|py|perl|ruby|php)$/
const inPlace = { sed: /^(-[a-z]*i|--in-place)/i, perl: /^-\w*i/ }

// The first of `paths`, the owned files a Bash command names, that it can write; undefined when it writes none.
function written(text, paths) {
  let commands
  try {
    commands = simpleCommands(text)
  } catch {
    return paths[0]
  }
  const made = commands.flatMap(({ words, targets }) => [...targets, ...(words.some((word) => base(word) === 'tee') ? words : [])]).map(base)

  for (const { words: all, targets, data } of commands) {
    const target = paths.find((path) => targets.some((file) => canBe(file, path)))
    if (target) return target
    const start = all.findIndex((word) => !before.test(word))
    if (start === -1) continue
    const words = all.slice(start)
    const git = words[0] === 'git' && words.length > 1
    const program = base(words[git ? 1 : 0])
    const code = [...all, data].join('\n')
    const inCode = () => paths.find((path) => code.includes(ANY) || code.toLowerCase().includes(base(path).toLowerCase()))

    // Commands from a text, a variable, or a script this same command wrote.
    if (program.includes(ANY) || runners.test(program) || words.some((word) => shells.test(base(word)))) return paths[0]
    if (/[\\/]/.test(words[0]) && made.includes(program)) return paths[0]
    const interpreter = words.findIndex((word) => interpreters.test(base(word)))
    if (interpreter !== -1) {
      const rest = words.slice(interpreter + 1)
      const pipedIn = !data && rest.every((word) => word.startsWith('-'))
      if (pipedIn || rest.some((word) => made.includes(base(word)))) return paths[0]
      // With a script first, the rest is only its arguments.
      if ((rest[0] ?? '-').startsWith('-') && inCode()) return inCode()
    }
    if (/^[gmn]?awk$/.test(program) && /[>|]|inplace|system/.test(code) && inCode()) return inCode()

    const args = words.slice(1).map((word) => word.replace(/^--?[\w-]+=/, ''))
    // sed's own `w <file>`, which needs no -i.
    if (program === 'sed') {
      const files = args.flatMap((arg) => [...arg.matchAll(/w\s*([^\s;}]+)/g)].map((m) => m[1]))
      const file = paths.find((path) => files.some((name) => name.includes('/') && canBe(name, path)))
      if (file) return file
    }

    const writer = words.findIndex(
      (word, n) => /^(tee|mv|cp)$/.test(base(word)) || words.slice(n + 1).some((later) => inPlace[base(word)]?.test(later)),
    )
    if (writer === -1) continue
    // Run by another program (xargs, find -exec), which can hand it files named elsewhere.
    if (writer !== (git ? 1 : 0)) return paths[0]
    // mv and cp also write into a folder: one on the way to the file, or any at all with a file of the same name.
    const intoFolder = (arg, path) => {
      const name = arg.replace(/[\\/]+$/, '')
      return /(^|[\\/])\.\.?$/.test(name) || path.split('/').some((part) => canBe(base(name), part))
    }
    const file = paths.find((path) => args.some((arg) => canBe(arg, path) || (/^(mv|cp)$/.test(program) && intoFolder(arg, path))))
    if (file) return file
  }
}

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const file = input.tool_input?.file_path
const command = input.tool_name === 'Bash' ? String(input.tool_input?.command ?? '') : ''
if (!file && !command) process.exit(0)

// The checkout that holds the file: a worktree under .claude/worktrees has its own scripts/oracles.json.
let root = file ? dirname(resolve(file)) : resolve(input.cwd ?? '.')
while (!existsSync(join(root, 'package.json')) && dirname(root) !== root) root = dirname(root)
const config = join(root, 'scripts/oracles.json')
if (!existsSync(config)) process.exit(0)
const { sources, laws } = JSON.parse(readFileSync(config, 'utf8'))
const owned = (rel) => sources.includes(rel) || new RegExp(laws).test(rel)

let rel
if (file) {
  rel = relative(root, resolve(file)).replaceAll('\\', '/')
  if (!owned(rel)) process.exit(0)
} else {
  // shortcut: a command that writes owned files by other means (a node script) gets through; widen this if one does.
  const clean = (path) => path.replace(/^\.\//, '')
  const redirected = [...command.matchAll(/(?<![\d&])>>?\s*['"]?([\w./-]+)/g)].map((m) => clean(m[1]))
  const writes = /\bsed\b[^|;&]*\s-i|\bperl\b[^|;&]*\s-\w*i|\btee\b|\bmv\b|\bcp\b/.test(command)
  const named = writes ? (command.match(/[\w./-]+\.(?:tsx?|mjs)\b/g) ?? []).map(clean) : []
  // So far this is the whole command's text, where a file next to a write may only be read or quoted.
  const paths = [...redirected, ...named].filter(owned)
  rel = paths.length > 0 && written(command, paths)
  if (!rel) process.exit(0)
}

const marker = join(tmpdir(), `tack-oracle-hook-${String(input.session_id).replace(/\W/g, '')}`)
if (existsSync(marker)) process.exit(0)
writeFileSync(marker, '')

// The whole doc read earlier in this session is enough, from any checkout's copy: a Read with no offset or limit, or a
// shell command that prints all of it (cat, type or Get-Content, not piped on to head or the like).
const transcript = input.transcript_path && existsSync(input.transcript_path) ? readFileSync(input.transcript_path, 'utf8') : ''
if (/"name":"Read","input":\{"file_path":"[^"]*docs(?:\\\\|\/)oracles\.md"\}/.test(transcript)) process.exit(0)
const commands = [...transcript.matchAll(/"name":"(?:Bash|PowerShell)","input":\{"command":("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]))
const printsDoc = /(?:^|[;&|(]\s*)(?:cat|type|Get-Content|gc)\s+['"]?[^\s'"|;&]*docs[\\/]oracles\.md['"]?\s*(?:$|[;&)])/m
if (commands.some((command) => printsDoc.test(command))) process.exit(0)

process.stderr.write(
  `${rel} is oracle-owned (checked by \`pnpm oracles\`). Read docs/oracles.md in full before changing it: its laws belong to Nick, and the work goes oracle first. This change was stopped once; retry it after reading.\n`,
)
process.exit(2)
