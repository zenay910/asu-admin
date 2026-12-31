import { getApplianceById } from '../data/appliances.ts'
import { syncGoogleMerchantOnPublishedUpdate } from '../google-merchant.ts'
import { requireGoogleMerchantAdminUser } from './google-oauth.ts'
import type { Appliance } from '../types/inventory.ts'

export type GoogleMerchantPreviewSyncResult =
  | { ok: true; message: string }
  | { ok: false; message: string }

const PREVIEW_ONLY_MESSAGE =
  'Google Merchant preview sync is only available on Preview deployments.'
const GENERIC_FAILURE_MESSAGE =
  'Sync could not be confirmed. Google may have received part of the submission. Check Merchant Center and diagnostics before trying again.'
const SUCCESS_MESSAGE =
  'Google Merchant sync completed for this appliance.'

function unauthorizedMessage(
  auth: { ok: false; status: number; message: string },
): string {
  if (auth.status === 401) {
    return 'Sign in to sync with Google Merchant.'
  }
  return 'You are not authorized to run Google Merchant preview sync.'
}

export function isGoogleMerchantPreview(): boolean {
  return process.env.VERCEL_ENV === 'preview'
}

export const GOOGLE_MERCHANT_PREVIEW_APPLIANCE_ID =
  '6a9ee363-6190-49e3-ac1a-519e5fd69c81' as const

export const GOOGLE_MERCHANT_PREVIEW_MODEL = 'DLE3777W' as const

export const GOOGLE_MERCHANT_PREVIEW_PRICE = 309

export function isGoogleMerchantPreviewApplianceId(applianceId: string): boolean {
  return applianceId === GOOGLE_MERCHANT_PREVIEW_APPLIANCE_ID
}

type PreviewApplianceFields = Pick<
  Appliance,
  'id' | 'model_number' | 'price' | 'lifecycle_state' | 'status'
>

export function validateApplianceForGoogleMerchantPreviewSync(
  appliance: PreviewApplianceFields,
): { ok: true } | { ok: false; message: string } {
  if (!isGoogleMerchantPreviewApplianceId(appliance.id)) {
    return { ok: false, message: 'This appliance is not approved for preview sync.' }
  }

  if (appliance.model_number !== GOOGLE_MERCHANT_PREVIEW_MODEL) {
    return {
      ok: false,
      message: 'Appliance model no longer matches the approved preview listing.',
    }
  }

  if (Number(appliance.price) !== GOOGLE_MERCHANT_PREVIEW_PRICE) {
    return {
      ok: false,
      message: 'Appliance price no longer matches the approved preview listing.',
    }
  }

  if (appliance.lifecycle_state !== 'Listed') {
    return {
      ok: false,
      message: 'Appliance must be in the Listed lifecycle stage to sync.',
    }
  }

  if (appliance.status !== 'Published') {
    return {
      ok: false,
      message: 'Appliance must be Published on the storefront to sync.',
    }
  }

  return { ok: true }
}

export async function runGoogleMerchantPreviewManualSync(
  applianceId: string,
): Promise<GoogleMerchantPreviewSyncResult> {
  if (!isGoogleMerchantPreview()) {
    return { ok: false, message: PREVIEW_ONLY_MESSAGE }
  }

  const auth = await requireGoogleMerchantAdminUser()
  if (!auth.ok) {
    return { ok: false, message: unauthorizedMessage(auth) }
  }

  if (!isGoogleMerchantPreviewApplianceId(applianceId)) {
    return { ok: false, message: 'This appliance is not approved for preview sync.' }
  }

  const appliance = await getApplianceById(applianceId)
  if (!appliance) {
    return { ok: false, message: 'Appliance not found.' }
  }

  const validation = validateApplianceForGoogleMerchantPreviewSync(appliance)
  if (!validation.ok) {
    return validation
  }

  const syncResult = await syncGoogleMerchantOnPublishedUpdate(
    applianceId,
    (snapshot) => validateApplianceForGoogleMerchantPreviewSync(snapshot).ok,
  )
  if (!syncResult.synced) {
    return { ok: false, message: GENERIC_FAILURE_MESSAGE }
  }

  return { ok: true, message: SUCCESS_MESSAGE }
}
