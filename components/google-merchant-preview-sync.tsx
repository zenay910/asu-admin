'use client'

import { useState, useTransition } from 'react'
import { Store } from 'lucide-react'
import { syncGoogleMerchantPreviewAppliance } from '@/app/dashboard/inventory/[id]/google-merchant-actions'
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
import { formatMoney } from '@/lib/format'

type GoogleMerchantPreviewSyncProps = {
  applianceId: string
  modelNumber: string
  price: number
}

export function GoogleMerchantPreviewSync({
  applianceId,
  modelNumber,
  price,
}: GoogleMerchantPreviewSyncProps) {
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const [outcome, setOutcome] = useState<{
    kind: 'success' | 'error'
    message: string
  } | null>(null)
  const disabled = pending || outcome !== null

  const handleSync = () => {
    if (disabled) return
    startTransition(async () => {
      try {
        const result = await syncGoogleMerchantPreviewAppliance(applianceId)
        setOutcome({ kind: result.ok ? 'success' : 'error', message: result.message })
        if (result.ok) setOpen(false)
      } catch {
        setOutcome({
          kind: 'error',
          message: 'The result is unknown. Check Merchant Center and diagnostics before trying again.',
        })
      }
    })
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline" disabled={disabled}>
            <Store />
            Sync to Google
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sync to Google Merchant?</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-3 pt-1 text-sm text-muted-foreground">
                <p>
                  This sends <strong>real product data</strong> from this Preview
                  deployment to Google Merchant Center for the appliance below.
                </p>
                <ul className="list-inside list-disc space-y-1">
                  <li>
                    Model: <span className="text-foreground">{modelNumber}</span>
                  </li>
                  <li>
                    Price:{' '}
                    <span className="text-foreground">{formatMoney(price)}</span>
                  </li>
                </ul>
                <p className="text-foreground">
                  Confirm only if you intend to update the live Google listing.
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>
          {outcome?.kind === 'error' && (
            <p role="alert" className="text-sm text-destructive">
              {outcome.message}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              {outcome ? 'Close' : 'Cancel'}
            </Button>
            <Button type="button" onClick={handleSync} disabled={disabled}>
              {pending ? 'Syncing…' : 'Send to Google'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {!open && outcome ? (
        <p
          role="status"
          className={
            outcome.kind === 'success'
              ? 'max-w-xs text-xs text-green-700 dark:text-green-400'
              : 'max-w-xs text-xs text-destructive'
          }
        >
          {outcome.message}
        </p>
      ) : null}
    </div>
  )
}
