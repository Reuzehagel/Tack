import { deleteMember } from '@/data/members'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import { toast } from '@/design-system/components/toast'

// Confirms deleting an account, from Members or Agents; `onDeleted` reloads the page's list.
export default function DeleteMemberDialog({
  member,
  onClose,
  onDeleted,
}: {
  member: { id: string; name: string } | null
  onClose: () => void
  onDeleted: () => void
}) {
  const remove = (target: { id: string; name: string }) =>
    deleteMember(target.id).then(
      () => {
        toast(`${target.name} is deleted`)
        onDeleted()
      },
      (error: Error) => toast(`Couldn’t delete ${target.name}`, { description: error.message }),
    )

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm" className="flex flex-col gap-4">
        <DialogTitle>Delete {member?.name}?</DialogTitle>
        <DialogDescription>
          They’re signed out at once and their issues become unassigned. Their comments and activity stay, shown as by “Someone”. This can’t be
          undone.
        </DialogDescription>
        <div className="flex justify-end gap-2">
          <DialogClose render={<Button />}>Cancel</DialogClose>
          <DialogClose render={<Button variant="danger" />} onClick={() => member && remove(member)}>
            Delete
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
