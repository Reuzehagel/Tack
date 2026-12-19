import Avatar from '@/design-system/components/avatar'
import { usePeople } from '@/data/issues'

// Someone's picture by user id, for feeds that hold only the id. Reads the people list, so a new picture shows everywhere.
export default function PersonAvatar({ id, size = 'sm' }: { id: string | null; size?: 'xs' | 'sm' | 'lg' }) {
  const person = usePeople().find((candidate) => candidate.id === id)
  return <Avatar name={person?.name ?? 'Someone'} src={person?.avatarUrl} agent={person?.agent} size={size} />
}
