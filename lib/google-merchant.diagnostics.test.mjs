import './google-merchant.test-setup.mjs'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

const googleMerchantApi = await import('./google-merchant.ts')

describe('Google Merchant diagnostic sanitization', () => {
  it('redacts tokens and secrets from free-form text', () => {
    const sanitized = googleMerchantApi.redactSensitiveDiagnosticText(
      'refresh_token=abc123 access_token=zzz Bearer yyy client_secret=s3cr3t',
    )
    assert.doesNotMatch(sanitized, /abc123|zzz|yyy|s3cr3t/)
    assert.match(sanitized, /\[redacted\]/)
  })

  it('buildGoogleMerchantDiagnostic uses categories and http status', () => {
    const message = googleMerchantApi.buildGoogleMerchantDiagnostic({
      category: 'rate_limit',
      description: 'Too many requests refresh_token=hidden',
      httpStatus: 429,
    })
    assert.match(message, /\[rate_limit\]/)
    assert.match(message, /HTTP 429/)
    assert.doesNotMatch(message, /refresh_token=/)
  })

  it('classifyGoogleHttpFailure maps status codes to safe categories', () => {
    const auth = googleMerchantApi.classifyGoogleHttpFailure(
      401,
      'access_token leaked',
    )
    assert.equal(auth.category, 'authentication')
    assert.doesNotMatch(auth.description, /access_token/)
  })
})