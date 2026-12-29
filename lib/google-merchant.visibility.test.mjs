import './google-merchant.test-setup.mjs'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { visibility } from './google-merchant.test-fixtures.mjs'

const { planGoogleMerchantSyncFromStorefrontVisibility, isGoogleMerchantStorefrontVisible } =
  await import('./google-merchant.ts')

describe('planGoogleMerchantSyncFromStorefrontVisibility', () => {
  it('Listed Draft create → no sync', () => {
    const before = visibility({ status: 'Draft' })
    const after = visibility({ status: 'Draft' })
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(before, after).action,
      'none',
    )
  })

  it('publish on create Listed Draft → Published → IN_STOCK', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Draft' }),
        visibility({ status: 'Published' }),
      ).action,
      'in_stock',
    )
  })

  it('Draft → Published while Listed → IN_STOCK', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Draft' }),
        visibility({ status: 'Published' }),
      ).action,
      'in_stock',
    )
  })

  it('Published → Draft → OUT_OF_STOCK', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Published' }),
        visibility({ status: 'Draft' }),
      ).action,
      'out_of_stock',
    )
  })

  it('Published → Sold → OUT_OF_STOCK', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Published' }),
        { lifecycle_state: 'Retired', status: 'Sold' },
      ).action,
      'out_of_stock',
    )
  })

  it('Published on Listed → Refurbishment Draft → OUT_OF_STOCK', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Published' }),
        { lifecycle_state: 'Refurbishment', status: 'Draft' },
      ).action,
      'out_of_stock',
    )
  })

  it('non-visible → non-visible → none', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        { lifecycle_state: 'Intake', status: 'Draft' },
        { lifecycle_state: 'Refurbishment', status: 'Draft' },
      ).action,
      'none',
    )
  })

  it('non-visible → visible → IN_STOCK', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        { lifecycle_state: 'Listed', status: 'Draft' },
        visibility({ status: 'Published' }),
      ).action,
      'in_stock',
    )
  })

  it('visible → visible with relevant changes → update', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Published' }),
        visibility({ status: 'Published' }),
        true,
      ).action,
      'update',
    )
  })

  it('visible → visible without changes → none', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        visibility({ status: 'Published' }),
        visibility({ status: 'Published' }),
        false,
      ).action,
      'none',
    )
  })

  it('republish Listed Draft → Published → IN_STOCK', () => {
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        { lifecycle_state: 'Listed', status: 'Draft' },
        { lifecycle_state: 'Listed', status: 'Published' },
      ).action,
      'in_stock',
    )
  })

  it('inconsistent Published on non-Listed never IN_STOCK at planner', () => {
    assert.equal(
      isGoogleMerchantStorefrontVisible({
        lifecycle_state: 'Intake',
        status: 'Published',
      }),
      false,
    )
    assert.equal(
      planGoogleMerchantSyncFromStorefrontVisibility(
        { lifecycle_state: 'Intake', status: 'Draft' },
        { lifecycle_state: 'Intake', status: 'Published' },
      ).action,
      'none',
    )
  })
})