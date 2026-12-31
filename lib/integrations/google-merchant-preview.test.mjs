import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import { APPLIANCE_ID, appliance } from '../google-merchant.test-fixtures.mjs'

const ADMIN_ID = '22222222-2222-4222-8222-222222222222'
const OTHER_ID = '33333333-3333-4333-8333-333333333333'

const PREVIEW_APPLIANCE_ID = '6a9ee363-6190-49e3-ac1a-519e5fd69c81'

let mockAuthUser = null
let applianceRow = null
let syncCalls = 0
let snapshotGuard
let syncResult = { synced: true, availability: 'IN_STOCK' }
let inventoryUpdateCalls = 0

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

mock.module('../data/appliances.ts', {
  namedExports: {
    getApplianceById: async (id) =>
      applianceRow && applianceRow.id === id ? applianceRow : null,
    updateAppliance: async () => {
      inventoryUpdateCalls += 1
      throw new Error('inventory mutation should not run')
    },
  },
})

mock.module('../google-merchant.ts', {
  namedExports: {
    syncGoogleMerchantOnPublishedUpdate: async (applianceId, guard) => {
      snapshotGuard = guard
      syncCalls += 1
      return { ...syncResult, applianceId }
    },
  },
})

const preview = await import('./google-merchant-preview.ts')

function approvedAppliance(overrides = {}) {
  return appliance({
    id: PREVIEW_APPLIANCE_ID,
    model_number: preview.GOOGLE_MERCHANT_PREVIEW_MODEL,
    price: preview.GOOGLE_MERCHANT_PREVIEW_PRICE,
    lifecycle_state: 'Listed',
    status: 'Published',
    ...overrides,
  })
}

describe('google-merchant-preview sync', () => {
  beforeEach(() => {
    delete process.env.VERCEL_ENV
    delete process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS
    mockAuthUser = null
    applianceRow = approvedAppliance()
    syncCalls = 0
    snapshotGuard = undefined
    syncResult = { synced: true, availability: 'IN_STOCK' }
    inventoryUpdateCalls = 0
  })

  afterEach(() => {
    delete process.env.VERCEL_ENV
    delete process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS
  })

  it('rejects production deployments', async () => {
    process.env.VERCEL_ENV = 'production'
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: ADMIN_ID }

    const result = await preview.runGoogleMerchantPreviewManualSync(
      PREVIEW_APPLIANCE_ID,
    )

    assert.equal(result.ok, false)
    assert.match(result.message, /Preview/i)
    assert.equal(syncCalls, 0)
  })

  it('rejects when VERCEL_ENV is undefined', async () => {
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: ADMIN_ID }

    const result = await preview.runGoogleMerchantPreviewManualSync(
      PREVIEW_APPLIANCE_ID,
    )

    assert.equal(result.ok, false)
    assert.equal(syncCalls, 0)
  })

  it('rejects unauthorized users', async () => {
    process.env.VERCEL_ENV = 'preview'
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: OTHER_ID }

    const result = await preview.runGoogleMerchantPreviewManualSync(
      PREVIEW_APPLIANCE_ID,
    )

    assert.equal(result.ok, false)
    assert.match(result.message, /not authorized/i)
    assert.equal(syncCalls, 0)
  })

  it('rejects unauthenticated users', async () => {
    process.env.VERCEL_ENV = 'preview'
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID

    const result = await preview.runGoogleMerchantPreviewManualSync(
      PREVIEW_APPLIANCE_ID,
    )

    assert.equal(result.ok, false)
    assert.match(result.message, /Sign in/i)
    assert.equal(syncCalls, 0)
  })

  it('rejects incorrect appliance id', async () => {
    process.env.VERCEL_ENV = 'preview'
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: ADMIN_ID }
    applianceRow = approvedAppliance({ id: APPLIANCE_ID })

    const result = await preview.runGoogleMerchantPreviewManualSync(APPLIANCE_ID)

    assert.equal(result.ok, false)
    assert.match(result.message, /not approved/i)
    assert.equal(syncCalls, 0)
  })

  it('rejects incorrect model', async () => {
    process.env.VERCEL_ENV = 'preview'
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: ADMIN_ID }
    applianceRow = approvedAppliance({ model_number: 'OTHER-MODEL' })

    const result = await preview.runGoogleMerchantPreviewManualSync(
      PREVIEW_APPLIANCE_ID,
    )

    assert.equal(result.ok, false)
    assert.match(result.message, /model/i)
    assert.equal(syncCalls, 0)
  })

  it('rejects incorrect price', async () => {
    process.env.VERCEL_ENV = 'preview'
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: ADMIN_ID }
    applianceRow = approvedAppliance({ price: 310 })

    const result = await preview.runGoogleMerchantPreviewManualSync(
      PREVIEW_APPLIANCE_ID,
    )

    assert.equal(result.ok, false)
    assert.match(result.message, /price/i)
    assert.equal(syncCalls, 0)
  })

  it('rejects unpublished appliance', async () => {
    process.env.VERCEL_ENV = 'preview'
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: ADMIN_ID }
    applianceRow = approvedAppliance({ status: 'Draft' })

    const result = await preview.runGoogleMerchantPreviewManualSync(
      PREVIEW_APPLIANCE_ID,
    )

    assert.equal(result.ok, false)
    assert.match(result.message, /Published/i)
    assert.equal(syncCalls, 0)
  })

  it('rejects sold appliance', async () => {
    process.env.VERCEL_ENV = 'preview'
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: ADMIN_ID }
    applianceRow = approvedAppliance({ status: 'Sold' })

    const result = await preview.runGoogleMerchantPreviewManualSync(
      PREVIEW_APPLIANCE_ID,
    )

    assert.equal(result.ok, false)
    assert.match(result.message, /Published/i)
    assert.equal(syncCalls, 0)
  })

  it('runs authorized sync on preview', async () => {
    process.env.VERCEL_ENV = 'preview'
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: ADMIN_ID }

    const result = await preview.runGoogleMerchantPreviewManualSync(
      PREVIEW_APPLIANCE_ID,
    )

    assert.equal(result.ok, true)
    assert.equal(snapshotGuard(approvedAppliance()), true)
    assert.equal(snapshotGuard(approvedAppliance({ price: 310 })), false)
    assert.equal(snapshotGuard(approvedAppliance({ model_number: 'OTHER' })), false)
    assert.equal(snapshotGuard(approvedAppliance({ lifecycle_state: 'Sold' })), false)
    assert.equal(snapshotGuard(approvedAppliance({ id: APPLIANCE_ID })), false)
    assert.equal(syncCalls, 1)
    assert.equal(inventoryUpdateCalls, 0)
  })

  it('returns sanitized failure when Google sync fails', async () => {
    process.env.VERCEL_ENV = 'preview'
    process.env.GOOGLE_MERCHANT_ADMIN_USER_IDS = ADMIN_ID
    mockAuthUser = { id: ADMIN_ID }
    syncResult = {
      synced: false,
      reason: 'oauth refresh token invalid: secret-token-abc',
    }

    const result = await preview.runGoogleMerchantPreviewManualSync(
      PREVIEW_APPLIANCE_ID,
    )

    assert.equal(result.ok, false)
    assert.doesNotMatch(result.message, /secret-token-abc/)
    assert.doesNotMatch(result.message, /oauth/i)
    assert.equal(syncCalls, 1)
    assert.equal(inventoryUpdateCalls, 0)
  })
})
