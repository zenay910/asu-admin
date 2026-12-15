import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { initialPartFormValues } from '../types'
import PartForm from '../part-form'

export default async function NewPartPage({
  searchParams,
}: {
  searchParams: Promise<{ applianceId?: string; model?: string }>
}) {
  const params = await searchParams
  const applianceId = params.applianceId?.trim() ?? ''
  const model = typeof params.model === 'string' ? params.model.trim() : ''

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Add part"
        description="Creates a part via POST /api/parts. A photo or catalog lookup can fill the form before you save."
        actions={
          <Button asChild variant="outline">
            <Link href="/dashboard/parts">Back to list</Link>
          </Button>
        }
      />
      <div className="rounded-lg border border-border bg-card p-6 shadow-sm">
        <PartForm
          mode="create"
          initialValues={{
            ...initialPartFormValues,
            source_appliance_id: applianceId,
            source_model_number: model,
          }}
        />
      </div>
    </div>
  )
}
