import { deleteMember } from '@/data/members'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import { toast } from '@/design-system/components/toast'

// Confirms deleting an account, from Members or Agents; `onDeleted` reloads the page's list.
export default function DeleteMemberDialog({
  member,
  agent = false,
  onClose,
  onDeleted,
}: {
  member: { id: string; name: string } | null
  agent?: boolean
  onClose: () => void
  onDeleted: () => void
}) {
  const remove = (target: { id: string; name: string }) =>
    deleteMember(target.id).then(
      () => {
        toast(`${target.name} deleted`)
        onDeleted()
      },
      (error: Error) => toast(`Couldn’t delete ${target.name}`, { description: error.message }),
    )

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm" className="flex flex-col gap-4">
        <DialogTitle>Delete {member?.name}?</DialogTitle>
        <DialogDescription>
          {agent
            ? 'Its token stops working at once, its issues become unassigned, and its reactions are deleted. Its comments, documents and activity stay under the name “Someone”.'
            : 'They’re signed out at once, their issues become unassigned, questions waiting on them are withdrawn, and their reactions are deleted. Their comments, documents and activity stay under the name “Someone”.'}{' '}
          This can’t be undone.
        </DialogDescription>
        <div className="flex justify-end gap-2">
          <DialogClose render={<Button />}>Cancel</DialogClose>
          <DialogClose render={<Button variant="danger" />} onClick={() => member && remove(member)}>
            {agent ? 'Delete agent' : 'Delete member'}
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
