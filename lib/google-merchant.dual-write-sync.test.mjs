import './google-merchant.test-setup.mjs'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { APPLIANCE_ID, appliance } from './google-merchant.test-fixtures.mjs'
import { createMockSupabase, setGoogleMerchantTestDoubles } from './google-merchant.test-mocks.mjs'

const googleMerchantApi = await import('./google-merchant.ts')

let originalFetch

function successFetch() {
  const calls = { product: 0, local: 0 }
  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url.includes('oauth2.googleapis.com/token')) {
      return Response.json({ access_token: 'access-xyz' })
    }
    if (url.includes('productInputs:insert')) {
      calls.product += 1
      return Response.json({ name: 'product' }, { status: 200 })
    }
    if (url.includes('localInventories:insert')) {
      calls.local += 1
      return Response.json({ name: 'local' }, { status: 200 })
    }
    throw new Error(`Unexpected fetch: ${url}`)
  }
  return calls
}

/** Mirrors createApplianceDualWrite Google plan inputs (production exports only). */
function planGoogleAfterCreate(lifecycle_state, insertStatus, finalAppliance) {
  return googleMerchantApi.planGoogleMerchantSyncFromStorefrontVisibility(
    { lifecycle_state, status: insertStatus },
    finalAppliance,
  )
}

/** Mirrors updateApplianceDualWrite Google plan inputs. */
function planGoogleAfterUpdate(existing, finalAppliance, relevantContentChanged) {
  return googleMerchantApi.planGoogleMerchantSyncFromStorefrontVisibility(
    existing,
    finalAppliance,
    relevantContentChanged,
  )
}

describe('dual-write Google sync planning and call counts', () => {
  beforeEach(() => {
    originalFetch = globalThis.fetch
    setGoogleMerchantTestDoubles({
      appliance: appliance(),
      supabase: createMockSupabase({
        refreshToken: 'refresh-abc',
        applianceImageUrl: 'https://cdn.example/p.jpg',
      }),
    })
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('publish-on-create Listed → synchronizes exactly once', async () => {
    const plan = planGoogleAfterCreate(
      'Listed',
      'Draft',
      appliance({ status: 'Published' }),
    )
    assert.equal(plan.action, 'in_stock')
    const calls = successFetch()
    await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      plan,
    )
    assert.equal(calls.product, 1)
    assert.equal(calls.local, 1)
  })

  it('Draft create does not synchronize', async () => {
    const plan = planGoogleAfterCreate(
      'Listed',
      'Draft',
      appliance({ status: 'Draft' }),
    )
    assert.equal(plan.action, 'none')
    const calls = successFetch()
    const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      plan,
    )
    assert.equal(result, null)
    assert.equal(calls.product, 0)
    assert.equal(calls.local, 0)
  })

  it('deferred publication uses final visibility only (one IN_STOCK plan)', async () => {
    const existing = appliance({ status: 'Draft' })
    const finalPublished = appliance({ status: 'Published' })
    const intermediateWouldBeDraft = appliance({ status: 'Draft' })
    const midPlan = planGoogleAfterUpdate(
      existing,
      intermediateWouldBeDraft,
      false,
    )
    assert.equal(midPlan.action, 'none')
    const plan = planGoogleAfterUpdate(existing, finalPublished, false)
    assert.equal(plan.action, 'in_stock')
    const calls = successFetch()
    await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      plan,
    )
    assert.equal(calls.product, 1)
    assert.equal(calls.local, 1)
  })

  it('published catalog update triggers one sync cycle', async () => {
    const listedPublished = appliance()
    const plan = planGoogleAfterUpdate(
      listedPublished,
      appliance({ price: 750 }),
      googleMerchantApi.haveMerchantCatalogFieldsChanged(
        listedPublished,
        appliance({ price: 750 }),
      ),
    )
    assert.equal(plan.action, 'update')
    const calls = successFetch()
    await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      plan,
    )
    assert.equal(calls.product, 1)
    assert.equal(calls.local, 1)
  })

  it('rolled-back create leaves non-visible → no sync plan', async () => {
    const plan = planGoogleAfterCreate(
      'Listed',
      'Draft',
      appliance({ status: 'Draft' }),
    )
    assert.equal(plan.action, 'none')
  })
})