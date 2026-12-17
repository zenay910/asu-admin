import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import RefurbishmentIntakeForm from './refurbishment-intake-form'

export const maxDuration = 60

export default function NewRefurbishmentPage() {
  // #region agent log
  fetch('http://127.0.0.1:7657/ingest/16e57652-f765-46df-bd85-42a63c80c7c8', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Debug-Session-Id': 'fcb97f',
    },
    body: JSON.stringify({
      sessionId: 'fcb97f',
      runId: 'pre-fix',
      hypothesisId: 'H2',
      location: 'app/dashboard/refurbishments/new/page.tsx:render',
      message: 'NewRefurbishmentPage render',
      data: {},
      timestamp: Date.now(),
    }),
  }).catch(() => {})
  // #endregion

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Refurbishment intake"
        description="Add a unit entering the active bay workflow. Specs are AI-assisted; retail price and publish status are set later."
        actions={
          <Button asChild variant="outline" type="button">
            <Link href="/dashboard/refurbishments">Back to bays</Link>
          </Button>
        }
      />

      <div className="rounded-lg border border-border bg-card p-6 shadow-sm">
        <RefurbishmentIntakeForm />
      </div>
    </div>
  )
}
