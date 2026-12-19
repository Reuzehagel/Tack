// Reads answers from the terminal, keeping hidden ones off the screen. Piped input (no terminal) is read line by line.
import { stdin, stdout } from 'node:process'

let piped: string[] | undefined

async function readPipedLine() {
  if (!piped) {
    let text = ''
    for await (const chunk of stdin) text += chunk
    piped = text.split(/\r?\n/)
  }
  return piped.shift() ?? ''
}

function readTerminalLine(hidden: boolean) {
  return new Promise<string>((resolve) => {
    let answer = ''
    stdin.setRawMode(true)
    stdin.setEncoding('utf8')
    stdin.resume()
    const onData = (keys: string) => {
      for (const key of keys) {
        if (key === '\u0003') {
          stdout.write('\n')
          process.exit(130)
        }
        if (key === '\r' || key === '\n') {
          stdin.off('data', onData)
          stdin.setRawMode(false)
          stdin.pause()
          stdout.write('\n')
          resolve(answer)
          return
        }
        if (key === '\u007f' || key === '\b') {
          if (answer && !hidden) stdout.write('\b \b')
          answer = answer.slice(0, -1)
        } else if (key >= ' ') {
          answer += key
          if (!hidden) stdout.write(key)
        }
      }
    }
    stdin.on('data', onData)
  })
}

// The words of the command line that aren't flags, joined: `pnpm add-agent Link Bot --remote` gives "Link Bot".
export const argText = (argv: string[]) =>
  argv
    .filter((arg) => !arg.startsWith('--'))
    .join(' ')
    .trim()

export async function ask(question: string, { hidden = false } = {}) {
  stdout.write(question)
  if (stdin.isTTY) return readTerminalLine(hidden)
  const answer = await readPipedLine()
  stdout.write('\n')
  return answer
}
