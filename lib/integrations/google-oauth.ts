import type { NextRequest, NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { createClient } from '../supabase/server.ts'
import {
  generateGoogleOAuthState,
  GOOGLE_OAUTH_STATE_TTL_SECONDS,
  validateGoogleOAuthState,
} from './google-oauth-state.ts'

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

/** Parsed allowlist from GOOGLE_MERCHANT_ADMIN_USER_IDS (comma-separated UUIDs). */
export function getGoogleMerchantAdminUserIdAllowlist(): string[] | null {
  const raw = process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS
  if (raw === undefined || raw.trim() === '') {
    return null
  }
  const ids = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
  return ids.length > 0 ? ids : null
}

export function isGoogleMerchantAdminUser(userId: string): boolean {
  const allowlist = getGoogleMerchantAdminUserIdAllowlist()
  if (!allowlist) {
    return false
  }
  return allowlist.includes(userId)
}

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

/**
 * Google Merchant OAuth and diagnostics: authenticated user must be on
 * GOOGLE_MERCHANT_ADMIN_USER_IDS. Fails closed when allowlist is missing/empty.
 */
export async function requireGoogleMerchantAdminUser(): Promise<
  | { ok: true; user: User }
  | { ok: false; status: 401 | 403; message: string }
> {
  const auth = await requireGoogleIntegrationUser()
  if (!auth.ok) {
    return auth
  }

  const allowlist = getGoogleMerchantAdminUserIdAllowlist()
  if (!allowlist) {
    return {
      ok: false,
      status: 403,
      message: 'Google Merchant administration is not configured.',
    }
  }

  if (!allowlist.includes(auth.user.id)) {
    return { ok: false, status: 403, message: 'Forbidden' }
  }

  return auth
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