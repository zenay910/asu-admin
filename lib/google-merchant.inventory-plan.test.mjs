import './google-merchant.test-setup.mjs'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { appliance } from './google-merchant.test-fixtures.mjs'

const {
  planGoogleMerchantSyncFromStorefrontVisibility,
  haveMerchantCatalogFieldsChanged,
  primaryImageChangedForGoogle,
} = await import('./google-merchant.ts')

function planUpdateGoogleSync(existing, finalAppliance, prevLookup, nextLookup) {
  let relevant = haveMerchantCatalogFieldsChanged(existing, finalAppliance)
  const beforeVisible =
    existing.lifecycle_state === 'Listed' && existing.status === 'Published'
  const afterVisible =
    finalAppliance.lifecycle_state === 'Listed' &&
    finalAppliance.status === 'Published'
  if (beforeVisible && afterVisible) {
    if (primaryImageChangedForGoogle(prevLookup, nextLookup)) {
      relevant = true
    }
  }
  return planGoogleMerchantSyncFromStorefrontVisibility(
    existing,
    finalAppliance,
    relevant,
  )
}

describe('inventory update planning (production helpers)', () => {
  const listedPublished = appliance()
  const listedDraft = appliance({ status: 'Draft' })

  it('deferPublish final state only → one IN_STOCK decision', () => {
    const plan = planGoogleMerchantSyncFromStorefrontVisibility(
      listedDraft,
      appliance({ status: 'Published' }),
    )
    assert.equal(plan.action, 'in_stock')
  })

  it('published price change → update', () => {
    const plan = planUpdateGoogleSync(
      listedPublished,
      appliance({ price: 799 }),
      { status: 'ok', url: 'https://a/1.jpg' },
      { status: 'ok', url: 'https://a/1.jpg' },
    )
    assert.equal(plan.action, 'update')
  })

  it('published description change → update', () => {
    const plan = planUpdateGoogleSync(
      listedPublished,
      appliance({ description_long: 'Updated copy' }),
      { status: 'ok', url: 'https://a/1.jpg' },
      { status: 'ok', url: 'https://a/1.jpg' },
    )
    assert.equal(plan.action, 'update')
  })

  it('published title change → update', () => {
    const plan = planUpdateGoogleSync(
      listedPublished,
      appliance({ title: 'New title' }),
      { status: 'ok', url: 'https://a/1.jpg' },
      { status: 'ok', url: 'https://a/1.jpg' },
    )
    assert.equal(plan.action, 'update')
  })

  it('primary image replacement → update', () => {
    const plan = planUpdateGoogleSync(
      listedPublished,
      listedPublished,
      { status: 'ok', url: 'https://a/1.jpg' },
      { status: 'ok', url: 'https://a/2.jpg' },
    )
    assert.equal(plan.action, 'update')
  })

  it('primary image reorder changes first url → update', () => {
    const plan = planUpdateGoogleSync(
      listedPublished,
      listedPublished,
      { status: 'ok', url: 'https://a/second-was-first.jpg' },
      { status: 'ok', url: 'https://a/new-first.jpg' },
    )
    assert.equal(plan.action, 'update')
  })

  it('internal-only age change → no update', () => {
    const plan = planUpdateGoogleSync(
      listedPublished,
      appliance({ age: listedPublished.age + 1 }),
      { status: 'ok', url: 'https://a/1.jpg' },
      { status: 'ok', url: 'https://a/1.jpg' },
    )
    assert.equal(plan.action, 'none')
  })

  it('failed image lookup does not force update', () => {
    const plan = planUpdateGoogleSync(
      listedPublished,
      listedPublished,
      { status: 'lookup_failed' },
      { status: 'ok', url: 'https://a/2.jpg' },
    )
    assert.equal(plan.action, 'none')
  })

  it('failed publication would not reach planner (visibility stays non-visible)', () => {
    const plan = planGoogleMerchantSyncFromStorefrontVisibility(
      listedDraft,
      listedDraft,
    )
    assert.equal(plan.action, 'none')
  })
})