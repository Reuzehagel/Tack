// What a person reads when the Worker refuses what they typed. Its messages name the API's fields, for agents and scripts
// (worker/issue-input.ts, document-input.ts and account-input.ts), and some of those names are nowhere on screen.
const named: Record<string, string> = { body: 'text', content: 'document', description: 'description', title: 'title', name: 'name' }

const wordings: [pattern: RegExp, words: (...groups: string[]) => string | undefined][] = [
  [
    /^(\w+) must be at most (\d+) characters$/,
    (field, max) => named[field!] && `Shorten the ${named[field!]} to ${Number(max).toLocaleString('en-US')} characters or fewer.`,
  ],
  [/^(\w+) must be a non-empty string$/, (field) => named[field!] && `The ${named[field!]} can’t be empty.`],
  [/^name must be 1 to (\d+) characters$/, (max) => `Use a name of 1 to ${max} characters.`],
  [/^key must be (.+)$/, (rule) => `Use a key of ${rule}.`],
  [/^(label|document)s must be a list of up to (\d+) /, (thing, max) => `An issue holds up to ${max} ${thing}s. Take one off first.`],
  [/^No such (document|issue|project|question)$/, (thing) => `This ${thing} was deleted.`],
  [/^No such comment( of yours| to reply to)?$/, () => 'This comment was deleted.'],
  [/^The last open project can't be (?:archived|deleted)$/, () => 'This is the only open project. Create another one first.'],
  [/^This invite has expired or was taken back\. (.+)$/, (next) => `This invite has expired or was revoked. ${next}`],
  [/^repo must be a GitHub repository/, () => 'Enter the repository as owner/name, like utilo/tack.'],
]

export function plainWords(message: string) {
  for (const [pattern, words] of wordings) {
    const match = pattern.exec(message)
    if (match) return words(...match.slice(1)) ?? message
  }
  return message
}

// For the catch of a request that sends what someone typed: the same error, its message in plain words.
export function inPlainWords(error: Error): never {
  error.message = plainWords(error.message)
  throw error
}
