import type { NextRequest, NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import {
  generateGoogleOAuthState,
  GOOGLE_OAUTH_STATE_TTL_SECONDS,
  validateGoogleOAuthState,
} from '@/lib/integrations/google-oauth-state'

export {
  generateGoogleOAuthState,
  GOOGLE_OAUTH_STATE_TTL_SECONDS,
  validateGoogleOAuthState,
}
export type { GoogleOAuthStateValidationResult } from '@/lib/integrations/google-oauth-state'

export const GOOGLE_OAUTH_STATE_COOKIE = 'asu_google_merchant_oauth_state'
export const GOOGLE_OAUTH_USER_COOKIE = 'asu_google_merchant_oauth_uid'
export const GOOGLE_OAUTH_EXP_COOKIE = 'asu_google_merchant_oauth_exp'

const OAUTH_COOKIE_PATH = '/api/integrations/google'

function oauthCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: OAUTH_COOKIE_PATH,
    maxAge: maxAgeSeconds,
  }
}

export function appendGoogleOAuthStateCookies(
  response: NextResponse,
  state: string,
  userId: string,
): void {
  const expiresAtUnix = String(
    Math.floor(Date.now() / 1000) + GOOGLE_OAUTH_STATE_TTL_SECONDS,
  )
  const cookieOptions = oauthCookieOptions(GOOGLE_OAUTH_STATE_TTL_SECONDS)
  response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, state, cookieOptions)
  response.cookies.set(GOOGLE_OAUTH_USER_COOKIE, userId, cookieOptions)
  response.cookies.set(GOOGLE_OAUTH_EXP_COOKIE, expiresAtUnix, cookieOptions)
}

export function clearGoogleOAuthStateCookies(response: NextResponse): void {
  const clearOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: OAUTH_COOKIE_PATH,
    maxAge: 0,
  }
  response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, '', clearOptions)
  response.cookies.set(GOOGLE_OAUTH_USER_COOKIE, '', clearOptions)
  response.cookies.set(GOOGLE_OAUTH_EXP_COOKIE, '', clearOptions)
}

/**
 * ASU Admin is a single-tenant operator app: any authenticated Supabase user
 * matches existing `/dashboard` and API route conventions (no separate RBAC).
 */
export async function requireGoogleIntegrationUser(): Promise<
  | { ok: true; user: User }
  | { ok: false; status: 401; message: string }
> {
  const supabase = await createClient()
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()

  if (error || !user) {
    return { ok: false, status: 401, message: 'Unauthorized' }
  }

  return { ok: true, user }
}

/** Same-origin redirect only (prevents open redirects). */
export function buildGoogleOAuthCompletionRedirect(
  request: NextRequest,
): URL {
  return new URL('/dashboard', request.nextUrl.origin)
}

export function readGoogleOAuthCookie(
  request: NextRequest,
  name: string,
): string | undefined {
  return request.cookies.get(name)?.value
}