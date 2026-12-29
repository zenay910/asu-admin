import './google-merchant.test-setup.mjs'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import {
  APPLIANCE_ID,
  appliance,
  clearMerchantTestEnv,
  setMerchantTestEnv,
} from './google-merchant.test-fixtures.mjs'
import { createMockSupabase, setGoogleMerchantTestDoubles } from './google-merchant.test-mocks.mjs'

const googleMerchantApi = await import('./google-merchant.ts')

let originalFetch

function fetchLog(handlers) {
  return async (input, init) => {
    const url = String(input)
    if (url.includes('oauth2.googleapis.com/token')) {
      return handlers.token(url, init)
    }
    if (url.includes('productInputs:insert')) {
      return handlers.product(url, init)
    }
    if (url.includes('localInventories:insert')) {
      return handlers.local(url, init)
    }
    throw new Error(`Unexpected fetch: ${url}`)
  }
}

describe('google merchant sync API (mocked)', () => {
  beforeEach(() => {
    originalFetch = globalThis.fetch
    setMerchantTestEnv()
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

  it('missing configuration is non-throwing', async () => {
    clearMerchantTestEnv(['GOOGLE_MERCHANT_ID'])
    const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      { action: 'in_stock' },
    )
    assert.ok(result)
    assert.equal(result.synced, false)
    setMerchantTestEnv()
  })

  it('missing refresh token is non-throwing', async () => {
    setGoogleMerchantTestDoubles({
      supabase: createMockSupabase({ refreshToken: '' }),
    })
    const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      { action: 'in_stock' },
    )
    assert.equal(result?.synced, false)
  })

  it('rejected refresh token is non-throwing', async () => {
    globalThis.fetch = fetchLog({
      token: async () =>
        Response.json(
          { error: 'invalid_grant', error_description: 'expired' },
          { status: 400 },
        ),
      product: async () => Response.json({}, { status: 500 }),
      local: async () => Response.json({}, { status: 500 }),
    })
    const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      { action: 'out_of_stock' },
    )
    assert.equal(result?.synced, false)
  })

  it('successful product and local inventory submission', async () => {
    const calls = { product: 0, local: 0 }
    globalThis.fetch = fetchLog({
      token: async () => Response.json({ access_token: 'access-xyz' }),
      product: async () => {
        calls.product += 1
        return Response.json({ name: 'product' }, { status: 200 })
      },
      local: async () => {
        calls.local += 1
        return Response.json({ name: 'local' }, { status: 200 })
      },
    })
    const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      { action: 'in_stock' },
    )
    assert.equal(result?.synced, true)
    assert.equal(calls.product, 1)
    assert.equal(calls.local, 1)
  })

  it('local inventory HTTP 500 after product success is non-throwing', async () => {
    const calls = { product: 0, local: 0 }
    globalThis.fetch = fetchLog({
      token: async () => Response.json({ access_token: 'access-xyz' }),
      product: async () => {
        calls.product += 1
        return Response.json({ name: 'product' }, { status: 200 })
      },
      local: async () => {
        calls.local += 1
        return Response.json({ error: { message: 'local fail' } }, { status: 500 })
      },
    })
    const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      { action: 'in_stock' },
    )
    assert.equal(result?.synced, false)
    assert.equal(calls.product, 1)
    assert.equal(calls.local, 1)
  })

  it('product HTTP 400 does not call local inventory', async () => {
    const calls = { product: 0, local: 0 }
    globalThis.fetch = fetchLog({
      token: async () => Response.json({ access_token: 'access-xyz' }),
      product: async () => {
        calls.product += 1
        return Response.json({ error: { message: 'bad product' } }, { status: 400 })
      },
      local: async () => {
        calls.local += 1
        return Response.json({}, { status: 200 })
      },
    })
    const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      { action: 'in_stock' },
    )
    assert.equal(result?.synced, false)
    assert.equal(calls.product, 1)
    assert.equal(calls.local, 0)
  })
})

describe('google merchant sync API status codes', () => {
  for (const status of [401, 403, 429, 500]) {
    it(`HTTP ${status} is non-throwing`, async () => {
      setGoogleMerchantTestDoubles({
        appliance: appliance(),
        supabase: createMockSupabase({
          refreshToken: 'refresh-abc',
          applianceImageUrl: 'https://cdn.example/p.jpg',
        }),
      })
      globalThis.fetch = fetchLog({
        token: async () => Response.json({ access_token: 'access-xyz' }),
        product: async () =>
          Response.json({ error: { message: 'fail' } }, { status }),
        local: async () => Response.json({}, { status: 200 }),
      })
      const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
        APPLIANCE_ID,
        { action: 'in_stock' },
      )
      assert.equal(result?.synced, false)
    })
  }
})

describe('google merchant network failures', () => {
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

  it('network failure on token refresh is non-throwing', async () => {
    globalThis.fetch = async () => {
      throw new Error('network down')
    }
    const result = await googleMerchantApi.syncGoogleMerchantOnStatusChange(
      APPLIANCE_ID,
      'Draft',
      'Published',
    )
    assert.equal(result.synced, false)
  })

  it('timeout error is non-throwing', async () => {
    globalThis.fetch = async () => {
      const err = new Error('timed out')
      err.name = 'TimeoutError'
      throw err
    }
    const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      { action: 'out_of_stock' },
    )
    assert.equal(result?.synced, false)
  })

  it('missing image records actionable diagnostic without throwing', async () => {
    setGoogleMerchantTestDoubles({
      appliance: appliance(),
      supabase: createMockSupabase({
        refreshToken: 'refresh-abc',
        applianceImageUrl: null,
      }),
    })
    globalThis.fetch = fetchLog({
      token: async () => Response.json({ access_token: 'access-xyz' }),
      product: async () => Response.json({}, { status: 200 }),
      local: async () => Response.json({}, { status: 200 }),
    })
    const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      { action: 'in_stock' },
    )
    assert.equal(result?.synced, false)
    assert.match(result?.reason ?? '', /no image/i)
  })

  it('diagnostic upsert failure still non-throwing', async () => {
    setGoogleMerchantTestDoubles({
      appliance: appliance(),
      supabase: createMockSupabase({
        refreshToken: 'refresh-abc',
        applianceImageUrl: 'https://cdn.example/p.jpg',
        upsertShouldFail: true,
      }),
    })
    globalThis.fetch = fetchLog({
      token: async () => Response.json({ access_token: 'access-xyz' }),
      product: async () =>
        Response.json({ error: { message: 'fail' } }, { status: 500 }),
      local: async () => Response.json({}, { status: 200 }),
    })
    const result = await googleMerchantApi.runGoogleMerchantVisibilitySyncPlan(
      APPLIANCE_ID,
      { action: 'in_stock' },
    )
    assert.equal(result?.synced, false)
  })
})