import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  isGoogleMerchantSyncSuppressed,
  withGoogleMerchantSyncSuppressed,
} from './google-merchant-sync-suppression.ts'

describe('withGoogleMerchantSyncSuppressed', () => {
  it('default state is unsuppressed', () => {
    assert.equal(isGoogleMerchantSyncSuppressed(), false)
  })

  it('suppression active inside wrapped operation', async () => {
    await withGoogleMerchantSyncSuppressed(async () => {
      assert.equal(isGoogleMerchantSyncSuppressed(), true)
    })
  })

  it('suppression survives awaited async work', async () => {
    await withGoogleMerchantSyncSuppressed(async () => {
      await Promise.resolve()
      assert.equal(isGoogleMerchantSyncSuppressed(), true)
    })
  })

  it('suppression absent outside operation', async () => {
    await withGoogleMerchantSyncSuppressed(async () => {})
    assert.equal(isGoogleMerchantSyncSuppressed(), false)
  })

  it('suppression restored after exception', async () => {
    await assert.rejects(
      withGoogleMerchantSyncSuppressed(async () => {
        throw new Error('boom')
      }),
    )
    assert.equal(isGoogleMerchantSyncSuppressed(), false)
  })

  it('concurrent independent operations remain isolated', async () => {
    const results = await Promise.all([
      withGoogleMerchantSyncSuppressed(async () => {
        await Promise.resolve()
        return isGoogleMerchantSyncSuppressed()
      }),
      (async () => isGoogleMerchantSyncSuppressed())(),
      withGoogleMerchantSyncSuppressed(async () => {
        await Promise.resolve()
        return isGoogleMerchantSyncSuppressed()
      }),
    ])
    assert.deepEqual(results, [true, false, true])
  })

  it('nested suppression remains suppressed', async () => {
    await withGoogleMerchantSyncSuppressed(async () => {
      await withGoogleMerchantSyncSuppressed(async () => {
        assert.equal(isGoogleMerchantSyncSuppressed(), true)
      })
      assert.equal(isGoogleMerchantSyncSuppressed(), true)
    })
  })
})