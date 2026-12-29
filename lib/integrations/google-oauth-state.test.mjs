import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  generateGoogleOAuthState,
  validateGoogleOAuthState,
} from './google-oauth-state.ts'

describe('google-oauth state', () => {
  it('generateGoogleOAuthState returns distinct high-entropy values', () => {
    const a = generateGoogleOAuthState()
    const b = generateGoogleOAuthState()
    assert.notEqual(a, b)
    assert.ok(a.length >= 32)
  })

  it('validateGoogleOAuthState accepts matching bound session', () => {
    const state = 'test-state-value'
    const userId = 'user-123'
    const nowMs = 1_700_000_000_000
    const result = validateGoogleOAuthState({
      queryState: state,
      cookieState: state,
      cookieUserId: userId,
      cookieExpiresAt: String(Math.floor(nowMs / 1000) + 300),
      currentUserId: userId,
      nowMs,
    })
    assert.equal(result.valid, true)
  })

  it('validateGoogleOAuthState rejects mismatch', () => {
    const result = validateGoogleOAuthState({
      queryState: 'a',
      cookieState: 'b',
      cookieUserId: 'user-1',
      cookieExpiresAt: String(Math.floor(Date.now() / 1000) + 300),
      currentUserId: 'user-1',
    })
    assert.equal(result.valid, false)
  })

  it('validateGoogleOAuthState rejects expired state', () => {
    const state = 'same-state'
    const nowMs = 1_700_000_000_000
    const result = validateGoogleOAuthState({
      queryState: state,
      cookieState: state,
      cookieUserId: 'user-1',
      cookieExpiresAt: String(Math.floor(nowMs / 1000) - 1),
      currentUserId: 'user-1',
      nowMs,
    })
    assert.equal(result.valid, false)
    if (!result.valid) {
      assert.match(result.reason, /expired/i)
    }
  })

  it('validateGoogleOAuthState rejects user mismatch', () => {
    const state = 'same-state'
    const nowMs = 1_700_000_000_000
    const result = validateGoogleOAuthState({
      queryState: state,
      cookieState: state,
      cookieUserId: 'initiator',
      cookieExpiresAt: String(Math.floor(nowMs / 1000) + 300),
      currentUserId: 'other-user',
      nowMs,
    })
    assert.equal(result.valid, false)
  })
})