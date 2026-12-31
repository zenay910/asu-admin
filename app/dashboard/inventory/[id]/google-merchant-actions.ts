'use server'

import {
  runGoogleMerchantPreviewManualSync,
  type GoogleMerchantPreviewSyncResult,
} from '@/lib/integrations/google-merchant-preview'

export type { GoogleMerchantPreviewSyncResult }

export async function syncGoogleMerchantPreviewAppliance(
  applianceId: string,
): Promise<GoogleMerchantPreviewSyncResult> {
  return runGoogleMerchantPreviewManualSync(applianceId)
}