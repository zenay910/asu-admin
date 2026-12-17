import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { listBays } from '@/lib/data/bays'
import {
  listActiveBayAssignmentsWithAppliances,
  listRefurbishmentParts,
  listStagingRefurbishmentsWithAppliances,
  type RefurbishmentPartLine,
} from '@/lib/data/refurbishments'
import ActiveBayDashboard, {
  type BayAssignmentMap,
} from './active-bay-dashboard'

export default async function RefurbishmentsPage() {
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
      hypothesisId: 'H1',
      location: 'app/dashboard/refurbishments/page.tsx:entry',
      message: 'RefurbishmentsPage load start',
      data: {},
      timestamp: Date.now(),
    }),
  }).catch(() => {})
  // #endregion

  let bays
  let assignments
  let stagingOptions
  try {
    ;[bays, assignments, stagingOptions] = await Promise.all([
      listBays(),
      listActiveBayAssignmentsWithAppliances(),
      listStagingRefurbishmentsWithAppliances(),
    ])
  } catch (loadError) {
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
        hypothesisId: 'H1',
        location: 'app/dashboard/refurbishments/page.tsx:loadError',
        message: 'RefurbishmentsPage data load failed',
        data: {
          error:
            loadError instanceof Error ? loadError.message : String(loadError),
        },
        timestamp: Date.now(),
      }),
    }).catch(() => {})
    // #endregion
    throw loadError
  }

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
      hypothesisId: 'H1',
      location: 'app/dashboard/refurbishments/page.tsx:loaded',
      message: 'RefurbishmentsPage data loaded',
      data: {
        bayCount: bays.length,
        assignmentCount: assignments.length,
        stagingCount: stagingOptions.length,
      },
      timestamp: Date.now(),
    }),
  }).catch(() => {})
  // #endregion

  const dryerBays = bays.filter((bay) => bay.machine_type === 'Dryer')
  const washerBays = bays.filter((bay) => bay.machine_type === 'Washer')

  const assignmentByBayId: BayAssignmentMap = {}
  for (const assignment of assignments) {
    const bayId = assignment.refurbishment.bay_id
    if (bayId) {
      assignmentByBayId[bayId] = assignment
    }
  }

  const partsEntries = await Promise.all(
    assignments.map(async (assignment) => {
      const parts = await listRefurbishmentParts(assignment.refurbishment.id)
      return [assignment.refurbishment.id, parts] as const
    }),
  )
  const partsByRefurbishmentId = Object.fromEntries(
    partsEntries,
  ) as Record<string, RefurbishmentPartLine[]>

  return (
    <div className="space-y-6">
      <PageHeader
        title="Active bays"
        description="Six-bay refurbishment floor — assign staging units to dryer or washer bays."
        actions={
          <Button asChild>
            <Link href="/dashboard/refurbishments/new">New intake</Link>
          </Button>
        }
      />

      <ActiveBayDashboard
        dryerBays={dryerBays}
        washerBays={washerBays}
        assignmentByBayId={assignmentByBayId}
        stagingOptions={stagingOptions}
        partsByRefurbishmentId={partsByRefurbishmentId}
      />
    </div>
  )
}
