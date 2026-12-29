import './google-merchant.test-setup.mjs'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { setMerchantTestEnv } from './google-merchant.test-fixtures.mjs'
import { createMockSupabase, setGoogleMerchantTestDoubles } from './google-merchant.test-mocks.mjs'

const googleMerchantApi = await import('./google-merchant.ts')

let originalFetch

describe('google merchant oauth persistence (mocked)', () => {
  beforeEach(() => {
    originalFetch = globalThis.fetch
    setMerchantTestEnv()
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('persists new refresh token', async () => {
    const supabase = createMockSupabase({ refreshToken: '' })
    setGoogleMerchantTestDoubles({ supabase })
    const result = await googleMerchantApi.persistGoogleMerchantRefreshToken(
      'new-refresh-token',
    )
    assert.equal(result.ok, true)
    assert.equal(result.storedNewToken, true)
  })

  it('preserves existing token when Google omits replacement', async () => {
    setGoogleMerchantTestDoubles({
      supabase: createMockSupabase({ refreshToken: 'keep-me' }),
    })
    const result = await googleMerchantApi.persistGoogleMerchantRefreshToken(
      undefined,
    )
    assert.equal(result.ok, true)
    assert.equal(result.storedNewToken, false)
  })

  it('fails when no incoming and none stored', async () => {
    setGoogleMerchantTestDoubles({
      supabase: createMockSupabase({ refreshToken: '' }),
    })
    const result = await googleMerchantApi.persistGoogleMerchantRefreshToken(null)
    assert.equal(result.ok, false)
  })

  it('exchange authorization code does not expose raw tokens in errors', async () => {
    globalThis.fetch = async () =>
      Response.json(
        { error: 'invalid_grant', error_description: 'denied' },
        { status: 400 },
      )
    const result =
      await googleMerchantApi.exchangeGoogleOAuthAuthorizationCode('auth-code')
    assert.equal(result.ok, false)
    assert.ok(result.message)
    assert.doesNotMatch(JSON.stringify(result), /refresh_token=/i)
    assert.match(result.message, /\[/)
  })

  it('diagnostics sanitize errors and omit secrets', async () => {
    const sanitized = googleMerchantApi.sanitizeGoogleMerchantDiagnosticError(
      'refresh_token=secret ' + 'x'.repeat(600),
    )
    assert.ok(sanitized)
    assert.ok(sanitized.length <= 501)
    const status = googleMerchantApi.getMerchantEnvStatus()
    assert.ok('GOOGLE_CLIENT_SECRET' in status.env)
    assert.equal(status.env.GOOGLE_CLIENT_SECRET, true)
    assert.equal(Array.isArray(status.missing), true)
    assert.equal(status.ready, true)
  })
})