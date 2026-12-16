'use client'

import { type ReactNode, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Ellipsis, Trash2 } from 'lucide-react'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { toast } from 'sonner'
import { deleteInventoryAppliance } from '@/app/dashboard/inventory/edit/actions'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

type DeleteApplianceDialogProps = {
  applianceId: string
  disabled?: boolean
  menu?: boolean
  children?: ReactNode
  label?: string
  variant?: 'destructive' | 'outline'
}

export function DeleteApplianceDialog({
  applianceId,
  disabled,
  menu,
  children,
  label = 'Delete appliance',
  variant = 'destructive',
}: DeleteApplianceDialogProps) {
  const trigger = useRef<HTMLButtonElement>(null)
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  const handleDelete = () => {
    startTransition(async () => {
      try {
        await deleteInventoryAppliance(applianceId)
        toast.success('Appliance deleted')
        setOpen(false)
        router.push('/dashboard/inventory/view')
        router.refresh()
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to delete appliance.'
        toast.error(message)
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {menu ? (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button ref={trigger} disabled={disabled} type="button" variant="outline" size="icon"
              aria-label="More appliance actions">
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            {children}
            {children && <DropdownMenuSeparator />}
            <DropdownMenuItem
              className="min-h-10 cursor-pointer text-[#B02030] focus:text-[#B02030] dark:text-red-400 dark:focus:text-red-400"
              onSelect={() => setOpen(true)}
            >
              <Trash2 /> {label}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <DialogTrigger asChild>
          <Button type="button" variant={variant}>{label}</Button>
        </DialogTrigger>
      )}
      <DialogContent onCloseAutoFocus={(event) => {
        if (trigger.current) {
          event.preventDefault()
          trigger.current.focus()
        }
      }}>
        <DialogHeader>
          <DialogTitle>Delete this appliance?</DialogTitle>
          <DialogDescription>
            This removes the appliance and mirrored product, all image rows, and
            storage files. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleDelete}
            disabled={pending}
          >
            {pending ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
