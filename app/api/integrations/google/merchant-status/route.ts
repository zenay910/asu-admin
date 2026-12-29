import { NextResponse } from 'next/server'
import {
  getGoogleMerchantSyncDiagnostics,
  getMerchantEnvStatus,
} from '@/lib/google-merchant'
import { requireGoogleMerchantAdminUser } from '@/lib/integrations/google-oauth'

export async function GET() {
  const auth = await requireGoogleMerchantAdminUser()
  if (!auth.ok) {
    return NextResponse.json(
      { success: false, error: auth.message },
      { status: auth.status },
    )
  }

  const { env, missing, ready: configurationComplete } = getMerchantEnvStatus()
  const diagnostics = await getGoogleMerchantSyncDiagnostics()

  return NextResponse.json({
    success: true,
    configurationComplete,
    env,
    missingEnv: missing,
    oauthConfigured: Boolean(
      process.env.GOOGLE_CLIENT_ID &&
        process.env.GOOGLE_CLIENT_SECRET &&
        process.env.GOOGLE_REDIRECT_URI,
    ),
    hasRefreshToken: diagnostics.hasRefreshToken,
    lastSyncedAt: diagnostics.lastSyncedAt,
    lastError: diagnostics.lastError,
    storeSettingsReadable: diagnostics.serviceClientError === null,
    storeSettingsError: diagnostics.serviceClientError,
  })
}