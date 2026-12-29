import { NextResponse } from 'next/server'
import { GOOGLE_MERCHANT_OAUTH_SCOPE } from '@/lib/google-merchant'
import {
  appendGoogleOAuthStateCookies,
  generateGoogleOAuthState,
  requireGoogleMerchantAdminUser,
} from '@/lib/integrations/google-oauth'

export async function GET() {
  const auth = await requireGoogleMerchantAdminUser()
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status })
  }

  const clientId = process.env.GOOGLE_CLIENT_ID
  const redirectUri = process.env.GOOGLE_REDIRECT_URI

  if (!clientId || !redirectUri) {
    return NextResponse.json(
      {
        error: 'Google OAuth is not configured.',
        missing: [
          ...(!clientId ? (['GOOGLE_CLIENT_ID'] as const) : []),
          ...(!redirectUri ? (['GOOGLE_REDIRECT_URI'] as const) : []),
        ],
      },
      { status: 503 },
    )
  }

  const state = generateGoogleOAuthState()
  const authorizeUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  authorizeUrl.searchParams.set('client_id', clientId)
  authorizeUrl.searchParams.set('redirect_uri', redirectUri)
  authorizeUrl.searchParams.set('response_type', 'code')
  authorizeUrl.searchParams.set('scope', GOOGLE_MERCHANT_OAUTH_SCOPE)
  authorizeUrl.searchParams.set('access_type', 'offline')
  authorizeUrl.searchParams.set('prompt', 'consent')
  authorizeUrl.searchParams.set('state', state)

  const response = NextResponse.redirect(authorizeUrl.toString())
  appendGoogleOAuthStateCookies(response, state, auth.user.id)
  return response
}