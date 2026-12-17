'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useParts } from '@/lib/hooks/use-parts'
import { consumePartsForRefurbishment } from '@/lib/operations/consume-parts-for-refurbishment'

type ConsumePartForRefurbishmentDialogProps = {
  refurbishmentId: string
  expectedBayId: string
  label?: string
}

export function ConsumePartForRefurbishmentDialog({
  refurbishmentId,
  expectedBayId,
  label = 'Add part',
}: ConsumePartForRefurbishmentDialogProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [partId, setPartId] = useState('')
  const [quantityInput, setQuantityInput] = useState('1')
  const [reason, setReason] = useState('')
  const [pending, startTransition] = useTransition()

  const { parts, loading, error, refetch } = useParts({})

  const sortedParts = useMemo(
    () =>
      [...parts].sort((a, b) =>
        (a.part_number ?? '').localeCompare(b.part_number ?? '', undefined, {
          sensitivity: 'base',
        }),
      ),
    [parts],
  )

  const catalogEmpty = !loading && !error && sortedParts.length === 0

  const selectedPart = useMemo(
    () => sortedParts.find((row) => row.id === partId) ?? null,
    [sortedParts, partId],
  )

  const quantity = useMemo(() => {
    const trimmed = quantityInput.trim()
    if (!trimmed) return null
    const value = Number(trimmed)
    if (!Number.isFinite(value) || !Number.isInteger(value)) return null
    return value
  }, [quantityInput])

  const exceedsStock =
    selectedPart != null &&
    quantity != null &&
    quantity > selectedPart.quantity_on_hand

  const quantityInvalid = quantity == null || quantity <= 0

  const resetForm = () => {
    setPartId('')
    setQuantityInput('1')
    setReason('')
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!partId) {
      toast.error('Select a part to consume.')
      return
    }
    if (quantityInvalid) {
      toast.error('Enter a positive whole-number quantity.')
      return
    }
    if (exceedsStock && selectedPart) {
      toast.error(
        `Not enough stock (on hand: ${selectedPart.quantity_on_hand}).`,
      )
      return
    }

    startTransition(async () => {
      const result = await consumePartsForRefurbishment(
        refurbishmentId,
        expectedBayId,
        partId,
        quantity!,
        { reason: reason.trim() || undefined },
      )
      if (!result.success) {
        toast.error(result.error)
        return
      }
      toast.success(
        `Consumed ${quantity} unit${quantity === 1 ? '' : 's'} (${result.quantityOnHand} on hand remaining)`,
      )
      setOpen(false)
      resetForm()
      router.refresh()
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) resetForm()
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-10"
          onClick={(e) => e.stopPropagation()}
        >
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Add part to this refurbishment</DialogTitle>
            <DialogDescription>
              Confirming reduces stock immediately. Discarding this report or
              failing completion does not return the part to inventory.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading parts…</p>
            ) : null}

            {error ? (
              <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                <p className="text-destructive">{error}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void refetch()}
                  disabled={pending}
                >
                  Retry load
                </Button>
              </div>
            ) : null}

            {catalogEmpty ? (
              <p className="text-sm text-muted-foreground">
                No parts are in the catalog yet. Describe what you used in the
                work notes instead. This dialog does not create a new stock row.
              </p>
            ) : null}

            {!loading && !error && sortedParts.length > 0 ? (
              <>
                <div className="space-y-2">
                  <Label
                    id="refurb-consume-part-label"
                    htmlFor="refurb-consume-part"
                  >
                    Part
                  </Label>
                  <Select
                    value={partId}
                    onValueChange={setPartId}
                    disabled={pending}
                  >
                    <SelectTrigger
                      id="refurb-consume-part"
                      aria-labelledby="refurb-consume-part-label"
                      className="min-h-11 w-full"
                    >
                      <SelectValue placeholder="Select part" />
                    </SelectTrigger>
                    <SelectContent>
                      {sortedParts.map((row) => (
                        <SelectItem key={row.id} value={row.id}>
                          {`${row.part_number || 'No part number'} — ${row.name} (${row.quantity_on_hand} on hand)`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="refurb-consume-quantity">Quantity</Label>
                  <Input
                    id="refurb-consume-quantity"
                    type="number"
                    min={1}
                    step={1}
                    required
                    value={quantityInput}
                    onChange={(e) => setQuantityInput(e.target.value)}
                    disabled={pending}
                  />
                  {selectedPart != null && quantity != null ? (
                    <p
                      className={
                        exceedsStock
                          ? 'text-sm font-medium text-destructive'
                          : 'text-sm text-muted-foreground'
                      }
                    >
                      {exceedsStock
                        ? `Not enough on hand (${selectedPart.quantity_on_hand} available). Choose a smaller quantity.`
                        : `${selectedPart.quantity_on_hand} on hand after confirmation: ${selectedPart.quantity_on_hand - quantity}`}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="refurb-consume-reason">Reason (optional)</Label>
                  <Textarea
                    id="refurb-consume-reason"
                    rows={2}
                    placeholder="e.g. Replaced belt"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    disabled={pending}
                  />
                </div>
              </>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation()
                setOpen(false)
              }}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                pending ||
                loading ||
                !!error ||
                !partId ||
                quantityInvalid ||
                exceedsStock ||
                sortedParts.length === 0
              }
            >
              {pending ? 'Confirming…' : 'Confirm use'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}