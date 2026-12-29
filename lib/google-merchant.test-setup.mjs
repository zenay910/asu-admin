import { appliance, setMerchantTestEnv } from './google-merchant.test-fixtures.mjs'
import {
  createMockSupabase,
  ensureGoogleMerchantMocks,
  setGoogleMerchantTestDoubles,
} from './google-merchant.test-mocks.mjs'

setMerchantTestEnv()
setGoogleMerchantTestDoubles({
  appliance: appliance(),
  supabase: createMockSupabase({
    refreshToken: 'refresh-abc',
    applianceImageUrl: 'https://cdn.example/p.jpg',
  }),
})
ensureGoogleMerchantMocks()

export * from './google-merchant.test-fixtures.mjs'
export {
  createMockSupabase,
  ensureGoogleMerchantMocks,
  setGoogleMerchantTestDoubles,
} from './google-merchant.test-mocks.mjs'