import { Link, createFileRoute } from '@tanstack/react-router'
import PageHeader from '@/components/issues/page-header'
import EmptyState from '@/design-system/components/empty-state'

// Any address no other page has.
export const Route = createFileRoute('/_app/$')({ component: NotFound })

function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" />
      <EmptyState>
        There’s nothing at this address.{' '}
        <Link to="/issues" className="text-fg-accent hover:underline">
          Back to all issues
        </Link>
      </EmptyState>
    </>
  )
}
