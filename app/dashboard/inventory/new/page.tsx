import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import InventoryForm from './inventory-form'

export const maxDuration = 60

export default function NewInventoryPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Add appliance"
        description="Save as draft keeps the listing off the storefront. Publish listing puts it online."
        actions={
          <>
            <Button asChild variant="outline" type="button">
              <Link href="/dashboard/inventory/view">Back to list</Link>
            </Button>
            <Button asChild variant="outline" type="button">
              <Link href="/dashboard/inventory/new/set">New set</Link>
            </Button>
          </>
        }
      />

      <div className="rounded-lg border border-border bg-card p-6 shadow-sm">
        <InventoryForm />
      </div>
    </div>
  )
}
