import { toast } from '@/design-system/components/toast'

// Copies text and says so, or says it couldn't (the browser can refuse clipboard access). `what` names it: "ID", "link".
export async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(`Copied ${what}`)
  } catch {
    toast(`Couldn’t copy ${what}`)
  }
}

// Copies the branch name on an issue's page; its row menu shows it.
export const copyBranchKeys = 'mod+shift+.'

// The git branch for an issue: its key, then the title's words, lowercase and joined by hyphens, cut at a word to stay
// short ("tck-12-fix-the-login-page"). The key in a branch name links its pull request to the issue.
export function branchName(issue: { key: string; title: string }) {
  const words = issue.title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  let name = issue.key.toLowerCase()
  for (const word of words) {
    if (name.length + word.length + 1 > 60) break
    name += `-${word}`
  }
  return name
}
