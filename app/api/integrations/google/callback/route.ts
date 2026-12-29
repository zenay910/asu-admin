import { NextRequest, NextResponse } from 'next/server'
import {
  exchangeGoogleOAuthAuthorizationCode,
  persistGoogleMerchantRefreshToken,
} from '@/lib/google-merchant'
import {
  buildGoogleOAuthCompletionRedirect,
  clearGoogleOAuthStateCookies,
  GOOGLE_OAUTH_EXP_COOKIE,
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_OAUTH_USER_COOKIE,
  readGoogleOAuthCookie,
  requireGoogleMerchantAdminUser,
  validateGoogleOAuthState,
} from '@/lib/integrations/google-oauth'

function oauthErrorRedirect(
  request: NextRequest,
  code: string,
): NextResponse {
  const url = buildGoogleOAuthCompletionRedirect(request)
  url.searchParams.set('google_merchant_error', code)
  const response = NextResponse.redirect(url)
  clearGoogleOAuthStateCookies(response)
  return response
}

export async function GET(request: NextRequest) {
  const auth = await requireGoogleMerchantAdminUser()
  if (!auth.ok) {
    const response = NextResponse.json(
      { error: auth.message },
      { status: auth.status },
    )
    clearGoogleOAuthStateCookies(response)
    return response
  }

  const oauthError = request.nextUrl.searchParams.get('error')
  if (oauthError) {
    return oauthErrorRedirect(request, 'authorization_denied')
  }

  const code = request.nextUrl.searchParams.get('code')
  if (!code) {
    return oauthErrorRedirect(request, 'missing_code')
  }

  const stateCheck = validateGoogleOAuthState({
    queryState: request.nextUrl.searchParams.get('state'),
    cookieState: readGoogleOAuthCookie(request, GOOGLE_OAUTH_STATE_COOKIE),
    cookieUserId: readGoogleOAuthCookie(request, GOOGLE_OAUTH_USER_COOKIE),
    cookieExpiresAt: readGoogleOAuthCookie(request, GOOGLE_OAUTH_EXP_COOKIE),
    currentUserId: auth.user.id,
  })

  if (!stateCheck.valid) {
    return oauthErrorRedirect(request, 'invalid_state')
  }

  const exchange = await exchangeGoogleOAuthAuthorizationCode(code)
  if (!exchange.ok) {
    console.error('[google-oauth] Token exchange failed:', exchange.message)
    return oauthErrorRedirect(request, 'token_exchange_failed')
  }

  const persist = await persistGoogleMerchantRefreshToken(exchange.refreshToken)
  if (!persist.ok) {
    console.error('[google-oauth] Persist failed:', persist.message)
    return oauthErrorRedirect(request, 'persist_failed')
  }

  const successUrl = buildGoogleOAuthCompletionRedirect(request)
  if (persist.storedNewToken) {
    successUrl.searchParams.set('google_merchant', 'connected')
  } else {
    successUrl.searchParams.set('google_merchant', 'already_connected')
  }

  const response = NextResponse.redirect(successUrl)
  clearGoogleOAuthStateCookies(response)
  return response
}