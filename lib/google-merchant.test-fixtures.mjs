/** Shared appliance fixtures for Google Merchant tests (not production code). */

export const APPLIANCE_ID = '11111111-1111-4111-8111-111111111111'

export function appliance(overrides = {}) {
  return {
    id: APPLIANCE_ID,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    title: 'Test Washer',
    brand: 'Speed Queen',
    price: 899,
    model_number: 'TR700',
    type: 'Washer',
    configuration: 'Top Load',
    dimensions: null,
    capacity: 3.2,
    fuel: 'Electric',
    unit_type: 'Individual',
    color: 'White',
    features: null,
    condition: 'Good',
    lifecycle_state: 'Listed',
    status: 'Published',
    description_long: 'Works great',
    age: 2,
    ...overrides,
  }
}

export function merchantConfig(overrides = {}) {
  return {
    merchantId: 'merchant-123',
    dataSourceId: 'ds-456',
    feedLabel: 'US',
    contentLanguage: 'en',
    currencyCode: 'USD',
    storefrontBaseUrl: 'https://store.example.com',
    storeCode: 'STORE01',
    clientId: 'client-id',
    clientSecret: 'client-secret',
    ...overrides,
  }
}

export function visibility(overrides = {}) {
  return {
    lifecycle_state: 'Listed',
    status: 'Published',
    ...overrides,
  }
}

export function setMerchantTestEnv() {
  const values = {
    GOOGLE_MERCHANT_ID: 'merchant-123',
    GOOGLE_MERCHANT_DATASOURCE_ID: 'ds-456',
    GOOGLE_MERCHANT_FEED_LABEL: 'US',
    GOOGLE_MERCHANT_CONTENT_LANGUAGE: 'en',
    GOOGLE_MERCHANT_CURRENCY: 'USD',
    STOREFRONT_BASE_URL: 'https://store.example.com',
    GOOGLE_MERCHANT_STORE_CODE: 'STORE01',
    GOOGLE_CLIENT_ID: 'client-id',
    GOOGLE_CLIENT_SECRET: 'client-secret',
    GOOGLE_REDIRECT_URI: 'https://admin.example.com/api/integrations/google/callback',
    NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
  }
  for (const [key, value] of Object.entries(values)) {
    process.env[key] = value
  }
  return values
}

export function clearMerchantTestEnv(keys) {
  for (const key of keys) {
    delete process.env[key]
  }
}