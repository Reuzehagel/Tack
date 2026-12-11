import { Link, createFileRoute } from '@tanstack/react-router'
import Button from '@/design-system/components/button'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3">
      <h1 className="text-2xl font-semibold">Tack</h1>
      <Button render={<Link to="/design-system" />}>Design system</Button>
    </main>
  )
}
