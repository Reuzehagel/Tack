import { toast } from '@/design-system/components/toast'

// Copies text and says so, or says it couldn't (the browser can refuse clipboard access). `what` names it: "ID", "link".
export async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(`Copied ${what}`)
  } catch {
    toast(`Couldn't copy ${what}`)
  }
}
