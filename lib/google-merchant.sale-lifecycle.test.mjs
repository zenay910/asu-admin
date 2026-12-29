import './google-merchant.test-setup.mjs'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { appliance, visibility } from './google-merchant.test-fixtures.mjs'

const { planGoogleMerchantSyncFromStorefrontVisibility } = await import(
  './google-merchant.ts'
)

describe('sale and lifecycle visibility decisions', () => {
  it('published appliance sale → OUT_OF_STOCK', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Published' }),
        { lifecycle_state: 'Retired', status: 'Sold' },
      ).action,
      'out_of_stock',
    )
  })

  it('unpublished appliance sale → no sync', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Draft' }),
        { lifecycle_state: 'Retired', status: 'Sold' },
      ).action,
      'none',
    )
  })

  it('failed sale (no visibility change) → no sync', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Draft' }),
        visibility({ status: 'Draft' }),
      ).action,
      'none',
    )
  })

  it('compensating rollback visibility unchanged → no sync', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Published' }),
        visibility({ status: 'Published' }),
      ).action,
      'none',
    )
  })

  it('Listed+Published → Refurbishment+Draft → OUT_OF_STOCK', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Published' }),
        { lifecycle_state: 'Refurbishment', status: 'Draft' },
      ).action,
      'out_of_stock',
    )
  })

  it('internal Refurbishment diagnostic transition stays non-visible', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        { lifecycle_state: 'Refurbishment', status: 'Draft' },
        { lifecycle_state: 'Refurbishment', status: 'Draft' },
      ).action,
      'none',
    )
  })

  it('post-sale sync plan matches sold appliance snapshot', () => {
    const before = visibility({ status: 'Published' })
    const sold = { lifecycle_state: 'Retired', status: 'Sold' }
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(before, sold).action,
      'out_of_stock',
    )
  })

  it('republish after refurbishment listing → IN_STOCK', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        { lifecycle_state: 'Listed', status: 'Draft' },
        appliance({ lifecycle_state: 'Listed', status: 'Published' }),
      ).action,
      'in_stock',
    )
  })
})