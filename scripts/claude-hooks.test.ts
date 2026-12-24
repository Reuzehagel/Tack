// The Claude hooks in .claude/hooks, run as Claude Code runs them: JSON on stdin, judged by exit code and output. A
// session that changes a hook can't see it fire (Claude Code reads its settings when the session starts), so these
// are how a hook change gets checked. lint-edit runs in a throwaway project outside the repo, with the repo's
// node_modules linked in, so nothing here touches files `pnpm check` is reading at the same time.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

// Starting a process takes ten times as long while other work fills every core, and one hook starts up to four.
vi.setConfig({ testTimeout: 60_000 })

// Run inside the pre-commit hook of a worktree, git's GIT_DIR would make the `git init` below re-initialise Tack's own
// repository as bare, and point the hooks' git calls at it.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name]

const repo = fileURLToPath(new URL('..', import.meta.url))
// The hooks keep state per session in the temp folder (oracle-edit's marker, lint-edit's snapshot), so they get one of
// this run's own: under the gap check Math.random repeats, and a file an earlier run left would answer for this one's
// "new" session (TCK-153).
const temp = mkdtempSync(join(tmpdir(), 'claude-hooks-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))
const hook = (name: string, input: object) => {
  const run = spawnSync(process.execPath, [join(repo, '.claude/hooks', name)], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp },
  })
  return { code: run.status, out: run.stdout, err: run.stderr }
}
const session = () => `test${Math.random().toString(36).slice(2)}`

describe('lint-edit', () => {
  let project: string
  let bare: string
  beforeAll(() => {
    project = mkdtempSync(join(tmpdir(), 'lint-edit-'))
    writeFileSync(join(project, 'package.json'), '{}')
    writeFileSync(
      join(project, '.oxlintrc.json'),
      JSON.stringify({
        plugins: ['react'],
        ignorePatterns: ['*.gen.ts'],
        rules: { 'no-unused-vars': 'warn', 'react/only-export-components': 'warn' },
      }),
    )
    symlinkSync(join(repo, 'node_modules'), join(project, 'node_modules'), 'junction')
    writeFileSync(join(project, '.gitignore'), 'node_modules\n')
    execFileSync('git', ['init', '-q'], { cwd: project, windowsHide: true })
    bare = mkdtempSync(join(tmpdir(), 'lint-edit-bare-'))
    writeFileSync(join(bare, 'package.json'), '{}')
    writeFileSync(join(bare, '.oxlintrc.json'), '{}')
  })
  afterAll(() => {
    rmSync(join(project, 'node_modules')) // the junction alone, not the repo's packages
    rmSync(project, { recursive: true, force: true })
    rmSync(bare, { recursive: true, force: true })
  })
  const file = (name: string, text: string) => {
    const path = join(project, name)
    writeFileSync(path, text)
    return path
  }
  const edit = (path: string) => hook('lint-edit.mjs', { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: path } })

  test('formats the edited file', () => {
    const path = file('format.ts', 'const  x={a:1}\nexport default x\n')
    expect(edit(path).code).toBe(0)
    expect(readFileSync(path, 'utf8')).toMatch(/const x = \{ a: 1 \}/)
  })

  test('a warning blocks, as pnpm lint fails on it', () => {
    const { code, err } = edit(
      file('Mixed.tsx', 'export function helper() {\n  return 1\n}\nexport default function Mixed() {\n  return <div />\n}\n'),
    )
    expect(code).toBe(2)
    expect(err).toContain('react(only-export-components)')
  })

  test('an unused import is only a note, since the next edit may use it', () => {
    const { code, out } = edit(file('unused.ts', "import { readFileSync } from 'node:fs'\nexport const a = 1\n"))
    expect(code).toBe(0)
    expect(out).toContain('unused so far')
    expect(out).toContain('readFileSync')
  })

  test('after Bash, formats what the command wrote since it began', () => {
    const id = session()
    // Changed just before the command, with a warning that would block: it's not the command's, so it's left alone.
    file('Earlier.tsx', 'export function helper() {\n  return 1\n}\nexport default function Earlier() {\n  return <div />\n}\n')
    expect(hook('lint-edit.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: id, cwd: project }).code).toBe(0)
    const path = file('bash.ts', 'const  y={b:2}\nexport default y\n')
    expect(hook('lint-edit.mjs', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, cwd: project }).code).toBe(0)
    expect(readFileSync(path, 'utf8')).toMatch(/const y = \{ b: 2 \}/)
  })

  test('after Bash, a file oxlint ignores passes, and a finding in another still blocks', () => {
    const run = (write: () => void) => {
      const id = session()
      expect(hook('lint-edit.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: id, cwd: project }).code).toBe(0)
      write()
      return hook('lint-edit.mjs', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, cwd: project })
    }
    expect(run(() => file('routes.gen.ts', 'export const a = 1\n'))).toEqual({ code: 0, out: '', err: '' })
    const both = run(() => {
      file('routes.gen.ts', 'export const a = 1\nexport const b = 2\n')
      file('Beside.tsx', 'export function helper() {\n  return 1\n}\nexport default function Beside() {\n  return <div />\n}\n')
    })
    expect(both.code).toBe(2)
    expect(both.err).toContain('Beside.tsx')
    expect(both.err).toContain('react(only-export-components)')
  })

  test.each([
    ['whole', '# Title\n\n- One\n<<<<<<< HEAD\n- Two\n||||||| 3a9090c\n- 2\n=======\n- Three\n>>>>>>> fix-editor\n'],
    ['half resolved', '# Title\n\n- One\n- Two\n=======\n- Three\n>>>>>>> fix-editor\n'],
    ['with CRLF line ends', '# Title\r\n\r\n<<<<<<<\r\n- Two\r\n=======\r\n- Three\r\n'],
  ])('leaves a file in conflict alone, %s', (_, text) => {
    const path = file('conflict.md', text)
    const { code, out } = edit(path)
    expect(code).toBe(0)
    expect(out).toContain('conflict markers in conflict.md')
    expect(readFileSync(path, 'utf8')).toBe(text)
  })

  test('a heading underlined with ======= is not a conflict', () => {
    const path = file('heading.md', 'Heading\n=======\n\n*  item\n')
    expect(edit(path).out).not.toContain('conflict')
    expect(readFileSync(path, 'utf8')).toContain('- item')
  })

  test('after Bash, a file in conflict does not keep the others from being formatted', () => {
    const id = session()
    expect(hook('lint-edit.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: id, cwd: project }).code).toBe(0)
    const text = '<<<<<<< HEAD\nconst  a=1\n=======\nconst  a=2\n>>>>>>> branch\n'
    const conflicted = file('conflict.ts', text)
    const clean = file('clean.ts', 'const  w={c:3}\nexport default w\n')
    expect(hook('lint-edit.mjs', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, cwd: project }).code).toBe(0)
    expect(readFileSync(conflicted, 'utf8')).toBe(text)
    expect(readFileSync(clean, 'utf8')).toMatch(/const w = \{ c: 3 \}/)
  })

  test('after Bash that made a nested repository, still runs', () => {
    const id = session()
    expect(hook('lint-edit.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: id, cwd: project }).code).toBe(0)
    mkdirSync(join(project, 'nested'))
    execFileSync('git', ['init', '-q'], { cwd: join(project, 'nested'), windowsHide: true })
    writeFileSync(join(project, 'nested', 'a.ts'), 'export const a = 1\n')
    expect(hook('lint-edit.mjs', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, cwd: project }).code).toBe(0)
  })

  test('after Bash with no start noted, does nothing', () => {
    const path = file('untouched.ts', 'const  z=1\nexport default z\n')
    expect(hook('lint-edit.mjs', { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: session(), cwd: project }).code).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('const  z=1\nexport default z\n')
  })

  test('before the install finishes, says so and steps aside', () => {
    const path = join(bare, 'a.ts')
    writeFileSync(path, 'const a=1\n')
    const { code, out } = edit(path)
    expect(code).toBe(0)
    expect(out).toContain('not installed yet')
  })
})

describe('oracle-edit', () => {
  let transcripts: string
  beforeAll(() => {
    transcripts = mkdtempSync(join(tmpdir(), 'oracle-edit-'))
    mkdirSync(transcripts, { recursive: true })
    const read = {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: join(repo, 'docs', 'oracles.md') } }] },
    }
    writeFileSync(join(transcripts, 'read.jsonl'), `${JSON.stringify(read)}\n`)
    writeFileSync(join(transcripts, 'none.jsonl'), '{}\n')
    const shell = (name: string, command: string) =>
      writeFileSync(
        join(transcripts, `${name}.jsonl`),
        `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command, description: 'x' } }] } })}\n`,
      )
    // The main checkout's copy, from a session now in a worktree, and on Windows paths.
    shell('cat', 'cat "C:\\Users\\Nick\\Desktop\\Tack\\docs\\oracles.md"')
    shell('cat-cd', 'cd ../.. && cat docs/oracles.md')
    shell('head', 'cat docs/oracles.md | head -50')
  })
  afterAll(() => rmSync(transcripts, { recursive: true, force: true }))
  const edit = (path: string, id = session(), transcript = 'none.jsonl') =>
    hook('oracle-edit.mjs', {
      session_id: id,
      tool_name: 'Edit',
      tool_input: { file_path: join(repo, path) },
      transcript_path: join(transcripts, transcript),
    })
  const bash = (command: string) => hook('oracle-edit.mjs', { session_id: session(), tool_name: 'Bash', cwd: repo, tool_input: { command } })

  test('the first change of an owned file is stopped once, with the doc to read', () => {
    const id = session()
    const first = edit('worker/github.ts', id)
    expect(first.code).toBe(2)
    expect(first.err).toContain('docs/oracles.md')
    expect(edit('worker/github.ts', id).code).toBe(0)
  })

  test('a session that read the doc in full goes through', () => {
    expect(edit('worker/github.ts', session(), 'read.jsonl').code).toBe(0)
  })

  test('so does one that printed it whole with cat, from any checkout, but not only its start', () => {
    expect(edit('worker/github.ts', session(), 'cat.jsonl').code).toBe(0)
    expect(edit('worker/github.ts', session(), 'cat-cd.jsonl').code).toBe(0)
    expect(edit('worker/github.ts', session(), 'head.jsonl').code).toBe(2)
  })

  test('files the oracles do not own go through', () => {
    expect(edit('scripts/tack.ts').code).toBe(0)
  })

  test('a Bash write to an owned file is stopped, a read is not', () => {
    expect(bash('sed -i s/a/b/ worker/issue-input.oracle.test.ts').code).toBe(2)
    expect(bash('echo x > ./worker/inbox.ts').code).toBe(2)
    expect(bash('pnpm exec vitest run worker/github.oracle.test.ts 2>&1 | tail').code).toBe(0)
    expect(bash('sed -i s/a/b/ scripts/tack.ts').code).toBe(0)
  })

  test.each([
    ['alone', 'sed -i s/a/b/ worker/github.ts'],
    ['after cd', 'cd /c/Tack && sed -i s/a/b/ worker/github.ts'],
    ['after ;', 'echo hi; sed -i s/a/b/ worker/github.ts'],
    ['after a line break', 'echo hi\nsed -i s/a/b/ worker/github.ts'],
    ['on a continued line', 'sed -i \\\n  s/a/b/ worker/github.ts'],
    ['in a pipeline', 'echo hi | sed -i s/a/b/ worker/github.ts | cat'],
    ['after a quoted ; and |', "sed -i 's/a;b|c/d/' worker/github.ts"],
    ['after an escaped ;', 'sed -i s/a\\;b/c/ worker/github.ts'],
    ['after an apostrophe in a comment', "echo hi # it's\nsed -i s/a/b/ worker/github.ts # it's"],
    ['in a loop', 'if true; then sed -i s/a/b/ worker/github.ts; fi'],
    ['in $(…) inside quotes', 'echo "$(sed -i s/a/b/ worker/github.ts)"'],
    ['in $(…) inside a heredoc', 'cat <<EOF\n$(sed -i s/a/b/ worker/github.ts)\nEOF'],
    ['in backticks inside quotes', 'echo "`sed -i s/a/b/ worker/github.ts`"'],
    ['after a heredoc', "cat <<'EOF' > notes.md\nit's text\nEOF\nsed -i s/a/b/ worker/github.ts"],
    ['with perl', 'perl -pi -e s/a/b/ worker/github.ts'],
    ['with tee', 'echo x | tee worker/github.ts'],
    ['with mv', 'mv new.ts worker/github.ts'],
    ['with git mv', 'git mv worker/github.ts worker/hub.ts'],
    ['with cp, quoted', 'cp "a b.ts" "worker/github.ts"'],
    ['with a redirect, quoted', 'echo x > "worker/github.ts"'],
    ['with an appending redirect', "echo x >> './worker/github.ts'"],
    ["with sed's own w", "sed -i s/a/b/ scripts/tack.ts; sed -n 's/a/b/w worker/github.ts' notes.md"],
    ["with awk's own redirect", `awk '{ print > "worker/github.ts" }' notes.md`],
  ])('a write to an owned file is stopped %s', (_, command) => {
    expect(bash(command).code).toBe(2)
  })

  // The write and the file's name are in different parts of the command.
  test.each([
    ['a variable', 'f=worker/github.ts; sed -i s/a/b/ "$f"'],
    ['a loop', 'for f in worker/github.ts; do sed -i s/a/b/ $f; done'],
    ['xargs', 'ls worker/github.ts | xargs sed -i s/a/b/'],
    ['find -exec', 'cat worker/github.ts; find worker -name "git*" -exec sed -i s/a/b/ {} +'],
    ['a glob', 'cat worker/github.ts; sed -i s/a/b/ worker/*.ts'],
    ['a folder entered first', 'cat worker/github.ts; cd worker && sed -i s/a/b/ github.ts'],
    ['an absolute path', 'cat worker/github.ts; sed -i s/a/b/ /c/Tack/worker/github.ts'],
    ['a copy into its folder', 'cat worker/github.ts; cp /tmp/github.ts worker/'],
    ['a function', 'swap() { sed -i s/a/b/ "$1"; }; swap worker/github.ts'],
    ['a shell given the text', 'bash -c "sed -i s/a/b/ worker/github.ts"'],
    ['a shell given a heredoc', "bash <<'EOF'\nsed -i s/a/b/ worker/github.ts\nEOF"],
    ['a shell piped into', "echo 'sed -i s/a/b/ worker/github.ts' | bash"],
    ['eval', "eval 'sed -i s/a/b/ worker/github.ts'"],
    ['a script it writes', "cat > fix.sh <<'EOF'\nsed -i s/a/b/ worker/github.ts\nEOF\n./fix.sh"],
    ['a node script it writes', "cat > fix.mjs <<'EOF'\nrun('cp a.ts worker/github.ts')\nEOF\nnode fix.mjs"],
    ['node -e', `node -e "run('cp a.ts worker/github.ts')"`],
    ['a quote left open', "grep foo worker/github.ts; sed -i 's/a/b/ scripts/tack.ts"],
  ])('a command that may write an owned file is stopped: %s', (_, command) => {
    expect(bash(command).code).toBe(2)
  })

  test.each([
    ['read before', 'grep -n foo worker/github.ts; sed -i s/a/b/ scripts/tack.ts'],
    ['read after', 'sed -i s/a/b/ scripts/tack.ts && cat worker/github.ts'],
    ['read into a pipe that writes elsewhere', 'grep -n foo worker/github.ts | tee notes.md'],
    ['read into a file', 'cp a.md b.md; cat worker/github.ts > notes.md'],
    ['printed with sed', "sed -i s/a/b/ scripts/tack.ts; sed -n '1,20p' worker/github.ts"],
    ['tested', 'sed -i s/a/b/ scripts/tack.ts\npnpm exec vitest run worker/github.oracle.test.ts 2>&1 | tail'],
    ['in quoted text', `pnpm tack mcp create_issue '{"description":"mv x worker/github.ts"}'; sed -i s/a/b/ scripts/tack.ts`],
    ['in quoted text that shows a redirect', 'pnpm tack mcp comment "echo x > worker/github.ts"'],
    ['in a heredoc', "cat > issue.md <<'EOF'\nIt's `sed -i s/a/b/ worker/github.ts`; that\nEOF\nsed -i s/a/b/ scripts/tack.ts"],
    ['in a heredoc inside $(…)', `git commit -m "$(cat <<'EOF'\nIt's cp x worker/github.ts\nEOF\n)"; sed -i s/a/b/ scripts/tack.ts`],
    ['in sample text for a script', "echo 'sed -i s/a/b/ worker/github.ts' | node .claude/hooks/oracle-edit.mjs"],
    ['in a comment', 'sed -i s/a/b/ scripts/tack.ts # not worker/github.ts'],
    ['beside a file in a folder from a variable', 'cat worker/github.ts; cp "$S/a.png" "$S/b.png"; sed -i s/a/b/ "$S/x.ts"'],
  ])('a command that only names an owned file goes through: %s', (_, command) => {
    expect(bash(command)).toEqual({ code: 0, out: '', err: '' })
  })
})
