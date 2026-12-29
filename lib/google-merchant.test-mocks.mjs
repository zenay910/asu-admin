import { mock } from 'node:test'
import { appliance } from './google-merchant.test-fixtures.mjs'

export function createMockSupabase(options = {}) {
  const refreshToken = options.refreshToken ?? 'refresh-token-test'
  const applianceImageUrl =
    options.applianceImageUrl === undefined
      ? 'https://cdn.example/a.jpg'
      : options.applianceImageUrl
  const upsertShouldFail = options.upsertShouldFail === true
  const settings = new Map(
    Object.entries({
      google_merchant_refresh_token: refreshToken,
      google_merchant_last_synced_at: '',
      google_merchant_last_error: '',
      ...(options.settings ?? {}),
    }),
  )

  function storeSettingsApi() {
    return {
      select() {
        return {
          eq(_column, settingKey) {
            return {
              async maybeSingle() {
                if (!settings.has(settingKey)) {
                  return { data: null, error: null }
                }
                return {
                  data: { setting_value: settings.get(settingKey) },
                  error: null,
                }
              },
            }
          },
          async in(_column, keys) {
            return {
              data: keys.map((setting_key) => ({
                setting_key,
                setting_value: settings.get(setting_key) ?? '',
              })),
              error: null,
            }
          },
        }
      },
      async upsert(rows) {
        if (upsertShouldFail) {
          return { error: { message: 'upsert failed' } }
        }
        const list = Array.isArray(rows) ? rows : [rows]
        for (const row of list) {
          settings.set(row.setting_key, row.setting_value)
        }
        return { error: null }
      },
    }
  }

  function imagesApi(table) {
    return {
      select() {
        return {
          eq() {
            return {
              order() {
                return {
                  limit() {
                    return {
                      async maybeSingle() {
                        if (table === 'appliance_images') {
                          if (options.applianceImageError) {
                            return { data: null, error: { message: 'read fail' } }
                          }
                          if (!applianceImageUrl) {
                            return { data: null, error: null }
                          }
                          return {
                            data: { photo_url: applianceImageUrl },
                            error: null,
                          }
                        }
                        return { data: null, error: null }
                      },
                    }
                  },
                }
              },
            }
          },
        }
      },
    }
  }

  return {
    from(table) {
      if (table === 'store_settings') {
        return storeSettingsApi()
      }
      if (table === 'appliance_images' || table === 'product_images') {
        return imagesApi(table)
      }
      throw new Error(`Unexpected table in mock supabase: ${table}`)
    },
    _settings: settings,
  }
}

let mockAppliance = appliance()
let mockSupabase = createMockSupabase()
let mocksInstalled = false

export function setGoogleMerchantTestDoubles(options = {}) {
  if (options.appliance) {
    mockAppliance = options.appliance
  }
  if (options.supabase) {
    mockSupabase = options.supabase
  } else if (options.supabaseOptions) {
    mockSupabase = createMockSupabase(options.supabaseOptions)
  }
}

export function ensureGoogleMerchantMocks() {
  if (mocksInstalled) {
    return
  }
  mock.module('./google-merchant-deps.ts', {
    namedExports: {
      getApplianceById: async (id) =>
        id === mockAppliance.id ? mockAppliance : null,
      createServiceClient: () => mockSupabase,
    },
  })
  mocksInstalled = true
}