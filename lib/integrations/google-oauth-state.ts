import { randomBytes, timingSafeEqual } from 'node:crypto'

export const GOOGLE_OAUTH_STATE_TTL_SECONDS = 600

export type GoogleOAuthStateValidationResult =
  | { valid: true }
  | { valid: false; reason: string }

export function generateGoogleOAuthState(): string {
  return randomBytes(32).toString('base64url')
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) {
    return false
  }
  return timingSafeEqual(bufA, bufB)
}

export function validateGoogleOAuthState(input: {
  queryState: string | null
  cookieState: string | undefined
  cookieUserId: string | undefined
  cookieExpiresAt: string | undefined
  currentUserId: string
  nowMs?: number
}): GoogleOAuthStateValidationResult {
  const {
    queryState,
    cookieState,
    cookieUserId,
    cookieExpiresAt,
    currentUserId,
    nowMs = Date.now(),
  } = input

  if (!queryState?.trim()) {
    return { valid: false, reason: 'Missing OAuth state parameter.' }
  }
  if (!cookieState?.trim()) {
    return { valid: false, reason: 'Missing OAuth state cookie.' }
  }
  if (!cookieUserId?.trim()) {
    return { valid: false, reason: 'Missing OAuth session binding.' }
  }
  if (!cookieExpiresAt?.trim()) {
    return { valid: false, reason: 'Missing OAuth state expiry.' }
  }

  const expiresAt = Number.parseInt(cookieExpiresAt, 10)
  if (!Number.isFinite(expiresAt)) {
    return { valid: false, reason: 'Invalid OAuth state expiry.' }
  }
  if (expiresAt * 1000 < nowMs) {
    return { valid: false, reason: 'OAuth state expired.' }
  }

  if (!timingSafeEqualString(queryState.trim(), cookieState.trim())) {
    return { valid: false, reason: 'OAuth state mismatch.' }
  }

  if (!timingSafeEqualString(cookieUserId.trim(), currentUserId)) {
    return { valid: false, reason: 'OAuth session user mismatch.' }
  }

  return { valid: true }
}