'use server'

import {
  runGoogleMerchantPreviewManualSync,
  type GoogleMerchantPreviewSyncResult,
} from '@/lib/integrations/google-merchant-preview'

export async function syncGoogleMerchantPreviewAppliance(
  applianceId: string,
): Promise<GoogleMerchantPreviewSyncResult> {
  return runGoogleMerchantPreviewManualSync(applianceId)
}