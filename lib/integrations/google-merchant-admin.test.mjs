import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'

const ADMIN_ID = '22222222-2222-4222-8222-222222222222'
const OTHER_ID = '33333333-3333-4333-8333-333333333333'

let mockAuthUser = null

mock.module('../supabase/server.ts', {
  namedExports: {
    createClient: async () => ({
      auth: {
        getUser: async () =>
          mockAuthUser
            ? { data: { user: mockAuthUser }, error: null }
            : {
                data: { user: null },
                error: { message: 'No session' },
              },
      },
    }),
  },
})

const oauth = await import('./google-oauth.ts')

describe('Google Merchant admin authorization', () => {
  beforeEach(() => {
    delete process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS
    mockAuthUser = null
  })

  afterEach(() => {
    delete process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS
    mockAuthUser = null
  })

  it('missing allowlist fails closed for admin checks', () => {
    assert.equal(oauth.getGoogleMerchantAdminUserIdAllowlist(), null)
    assert.equal(oauth.isGoogleMerchantAdminUser(ADMIN_ID), false)
  })

  it('empty allowlist fails closed', () => {
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = '   '
    assert.equal(oauth.getGoogleMerchantAdminUserIdAllowlist(), null)
  })

  it('authorized admin user is recognized', () => {
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = `${ADMIN_ID}, ${OTHER_ID}`
    assert.equal(oauth.isGoogleMerchantAdminUser(ADMIN_ID), true)
    assert.equal(oauth.isGoogleMerchantAdminUser('not-a-member'), false)
  })

  it('unauthenticated admin route receives 401', async () => {
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    const result = await oauth.requireGoogleMerchantAdminUser()
    assert.equal(result.ok, false)
    assert.equal(result.status, 401)
  })

  it('authenticated but unauthorized user receives 403', async () => {
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: OTHER_ID }
    const result = await oauth.requireGoogleMerchantAdminUser()
    assert.equal(result.ok, false)
    assert.equal(result.status, 403)
  })

  it('missing allowlist returns 403 even when authenticated', async () => {
    mockAuthUser = { id: ADMIN_ID }
    const result = await oauth.requireGoogleMerchantAdminUser()
    assert.equal(result.ok, false)
    assert.equal(result.status, 403)
  })

  it('authorized administrator passes gate', async () => {
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: ADMIN_ID }
    const result = await oauth.requireGoogleMerchantAdminUser()
    assert.equal(result.ok, true)
    assert.equal(result.user.id, ADMIN_ID)
  })
})