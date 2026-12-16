import { StatusBadge } from '@/components/status-badge'
import { isShowroomListing } from '@/lib/inventory/lifecycle'
import type { ApplianceStatus, LifecycleState } from '@/lib/types/inventory'

type ApplianceListingBadgesProps = {
  lifecycleState: LifecycleState
  status: ApplianceStatus | null
}

/** Prominent badges for inventory list/detail: one Draft/Published badge for showroom listings. */
export function ApplianceListingBadges({
  lifecycleState,
  status,
}: ApplianceListingBadgesProps) {
  if (isShowroomListing(lifecycleState, status)) {
    return <StatusBadge kind="appliance-status" value={status} />
  }

  return (
    <>
      <StatusBadge kind="lifecycle-state" value={lifecycleState} />
      <StatusBadge kind="appliance-status" value={status} />
    </>
  )
}

export function applianceListLifecycleLabel(
  lifecycleState: LifecycleState,
  status: ApplianceStatus | null,
): string | null {
  if (isShowroomListing(lifecycleState, status)) {
    return null
  }
  return lifecycleState
}