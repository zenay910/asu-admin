import {
  createServiceClient,
  getApplianceById,
} from './google-merchant-deps.ts'
import type { Appliance, ApplianceStatus } from '@/lib/types/inventory'

const REFRESH_TOKEN_KEY = 'google_merchant_refresh_token'
const LAST_ERROR_KEY = 'google_merchant_last_error'
const LAST_SYNCED_AT_KEY = 'google_merchant_last_synced_at'

/** OAuth scope for Merchant Center product and inventory management. */
export const GOOGLE_MERCHANT_OAUTH_SCOPE =
  'https://www.googleapis.com/auth/content'

const MAX_DIAGNOSTIC_ERROR_LENGTH = 500

/** Per-request ceiling for interactive OAuth (not counted against sync budget). */
const MERCHANT_OAUTH_FETCH_TIMEOUT_MS = 15_000

/** Total wall-clock budget for one inventory synchronization (token + Merchant API). */
const DEFAULT_MERCHANT_SYNC_BUDGET_MS = 10_000

function resolveMerchantSyncBudgetMs(): number {
  const override = process.env.GOOGLE_MERCHANT_SYNC_BUDGET_MS
  if (override && /^\d+$/.test(override.trim())) {
    return Number(override.trim())
  }
  return DEFAULT_MERCHANT_SYNC_BUDGET_MS
}

export type GoogleMerchantErrorCategory =
  | 'configuration'
  | 'authentication'
  | 'authorization'
  | 'rate_limit'
  | 'not_found'
  | 'validation'
  | 'network'
  | 'timeout'
  | 'upstream'
  | 'stale_state'
  | 'internal'

const SENSITIVE_DIAGNOSTIC_PATTERNS: ReadonlyArray<RegExp> = [
  /access_token[=:\s]["']?[A-Za-z0-9._~+/=-]+/gi,
  /refresh_token[=:\s]["']?[A-Za-z0-9._~+/=-]+/gi,
  /\bauthorization_code[=:\s]["']?[A-Za-z0-9._~+/=-]+/gi,
  /client_secret[=:\s]["']?[A-Za-z0-9._~+/=-]+/gi,
  /service[-_]?role[=:\s]["']?[A-Za-z0-9._~+/=-]+/gi,
  /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
]

export function redactSensitiveDiagnosticText(
  value: string | null | undefined,
): string {
  if (typeof value !== 'string') {
    return ''
  }
  let sanitized = value
  for (const pattern of SENSITIVE_DIAGNOSTIC_PATTERNS) {
    sanitized = sanitized.replace(pattern, '[redacted]')
  }
  return sanitized
}

export function buildGoogleMerchantDiagnostic(params: {
  category: GoogleMerchantErrorCategory
  description: string
  httpStatus?: number
}): string {
  const statusPart =
    params.httpStatus !== undefined ? ` HTTP ${params.httpStatus}` : ''
  const description = redactSensitiveDiagnosticText(params.description).trim()
  const body = description || 'Unexpected Google Merchant error.'
  const composed = `[${params.category}]${statusPart} ${body}`
  return sanitizeGoogleMerchantDiagnosticError(composed) ?? composed
}

export function classifyGoogleHttpFailure(
  httpStatus: number,
  rawHint?: string,
): { category: GoogleMerchantErrorCategory; description: string } {
  const hint = redactSensitiveDiagnosticText(rawHint).trim()
  if (httpStatus === 401) {
    return {
      category: 'authentication',
      description: hint || 'Google authentication failed.',
    }
  }
  if (httpStatus === 403) {
    return {
      category: 'authorization',
      description: hint || 'Google authorization failed.',
    }
  }
  if (httpStatus === 404) {
    return {
      category: 'not_found',
      description: hint || 'Google resource was not found.',
    }
  }
  if (httpStatus === 400 || httpStatus === 422) {
    return {
      category: 'validation',
      description: hint || 'Google rejected the request.',
    }
  }
  if (httpStatus === 429) {
    return {
      category: 'rate_limit',
      description: hint || 'Google rate limit exceeded.',
    }
  }
  if (httpStatus >= 500) {
    return {
      category: 'upstream',
      description: hint || 'Google upstream error.',
    }
  }
  return {
    category: 'upstream',
    description: hint || `Google request failed (${httpStatus}).`,
  }
}

export type GoogleMerchantAvailability = 'IN_STOCK' | 'OUT_OF_STOCK'

export type GoogleMerchantSyncResult =
  | { synced: true; availability: GoogleMerchantAvailability }
  | { synced: false; reason: string }

export type GoogleMerchantStatusChangeOptions = {
  /** When true, returns immediately without calling Google (e.g. sale rollback re-transition). */
  skipSync?: boolean
}

const LOCAL_INCLUDED_DESTINATIONS = [
  'LOCAL_INVENTORY_ADS',
  'FREE_LOCAL_LISTINGS',
] as const

const ONLINE_EXCLUDED_DESTINATIONS = [
  'SHOPPING_ADS',
  'DISPLAY_ADS',
  'FREE_LISTINGS',
  'YOUTUBE_SHOPPING',
  'YOUTUBE_SHOPPING_CHECKOUT',
  'YOUTUBE_AFFILIATE',
] as const

type MerchantProductInput = {
  offerId: string
  contentLanguage: string
  feedLabel: string
  legacyLocal: true
  productAttributes: {
    title: string
    description: string
    link: string
    imageLink: string
    price: {
      amountMicros: string
      currencyCode: string
    }
    availability: GoogleMerchantAvailability
    condition: 'NEW' | 'USED'
    brand: string
    includedDestinations: readonly string[]
    excludedDestinations: readonly string[]
  }
}

type LocalInventoryInput = {
  storeCode: string
  localInventoryAttributes: {
    price: {
      amountMicros: string
      currencyCode: string
    }
    availability: GoogleMerchantAvailability
  }
}

type MerchantConfig = {
  merchantId: string
  dataSourceId: string
  feedLabel: string
  contentLanguage: string
  currencyCode: string
  storefrontBaseUrl: string
  storeCode: string
  clientId: string
  clientSecret: string
}

const MERCHANT_ENV_KEYS = [
  'GOOGLE_MERCHANT_ID',
  'GOOGLE_MERCHANT_DATASOURCE_ID',
  'GOOGLE_MERCHANT_FEED_LABEL',
  'GOOGLE_MERCHANT_CONTENT_LANGUAGE',
  'GOOGLE_MERCHANT_CURRENCY',
  'STOREFRONT_BASE_URL',
  'GOOGLE_MERCHANT_STORE_CODE',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
] as const

export type MerchantEnvKey = (typeof MERCHANT_ENV_KEYS)[number]

function readRequiredMerchantEnv(): Record<MerchantEnvKey, string | undefined> {
  return {
    GOOGLE_MERCHANT_ID: process.env.GOOGLE_MERCHANT_ID,
    GOOGLE_MERCHANT_DATASOURCE_ID: process.env.GOOGLE_MERCHANT_DATASOURCE_ID,
    GOOGLE_MERCHANT_FEED_LABEL: process.env.GOOGLE_MERCHANT_FEED_LABEL,
    GOOGLE_MERCHANT_CONTENT_LANGUAGE: process.env.GOOGLE_MERCHANT_CONTENT_LANGUAGE,
    GOOGLE_MERCHANT_CURRENCY: process.env.GOOGLE_MERCHANT_CURRENCY,
    STOREFRONT_BASE_URL: process.env.STOREFRONT_BASE_URL,
    GOOGLE_MERCHANT_STORE_CODE: process.env.GOOGLE_MERCHANT_STORE_CODE,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  }
}

function getMissingMerchantEnvKeys(
  required: Record<MerchantEnvKey, string | undefined>,
): MerchantEnvKey[] {
  return MERCHANT_ENV_KEYS.filter((key) => !required[key])
}

/** Secret-safe env presence check for diagnostics (never returns values). */
export function getMerchantEnvStatus(): {
  env: Record<MerchantEnvKey, boolean>
  missing: MerchantEnvKey[]
  ready: boolean
} {
  const required = readRequiredMerchantEnv()
  const missing = getMissingMerchantEnvKeys(required)
  const env = Object.fromEntries(
    MERCHANT_ENV_KEYS.map((key) => [key, Boolean(required[key])]),
  ) as Record<MerchantEnvKey, boolean>

  return { env, missing, ready: missing.length === 0 }
}

function getMerchantConfig(): MerchantConfig | null {
  const required = readRequiredMerchantEnv()
  const missing = getMissingMerchantEnvKeys(required)

  if (missing.length > 0) {
    console.error('[google-merchant] Missing env vars:', missing.join(', '))
    return null
  }

  return {
    merchantId: required.GOOGLE_MERCHANT_ID!,
    dataSourceId: required.GOOGLE_MERCHANT_DATASOURCE_ID!,
    feedLabel: required.GOOGLE_MERCHANT_FEED_LABEL!,
    contentLanguage: required.GOOGLE_MERCHANT_CONTENT_LANGUAGE!,
    currencyCode: required.GOOGLE_MERCHANT_CURRENCY!,
    storefrontBaseUrl: required.STOREFRONT_BASE_URL!.replace(/\/$/, ''),
    storeCode: required.GOOGLE_MERCHANT_STORE_CODE!,
    clientId: required.GOOGLE_CLIENT_ID!,
    clientSecret: required.GOOGLE_CLIENT_SECRET!,
  }
}

class MerchantSyncBudget {
  private readonly deadlineMs: number

  constructor(budgetMs = resolveMerchantSyncBudgetMs()) {
    this.deadlineMs = Date.now() + budgetMs
  }

  remainingMs(): number {
    return Math.max(0, this.deadlineMs - Date.now())
  }

  signalForNextRequest(): AbortSignal {
    const remaining = this.remainingMs()
    if (remaining <= 0) {
      throw new Error('Google Merchant sync time budget exceeded.')
    }
    return AbortSignal.timeout(remaining)
  }
}

async function oauthMerchantFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  try {
    return await fetch(input, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(MERCHANT_OAUTH_FETCH_TIMEOUT_MS),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error(
        `Google OAuth request timed out after ${MERCHANT_OAUTH_FETCH_TIMEOUT_MS}ms`,
      )
    }
    throw error
  }
}

async function syncMerchantFetch(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  budget: MerchantSyncBudget,
): Promise<Response> {
  try {
    return await fetch(input, {
      ...init,
      signal: init?.signal ?? budget.signalForNextRequest(),
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      const budgetExceeded = budget.remainingMs() <= 0
      throw new Error(
        budgetExceeded
          ? 'Google Merchant sync time budget exceeded.'
          : 'Google Merchant request timed out.',
      )
    }
    throw error
  }
}

/**
 * Dual-write uses a shared UUID: `products.id` equals `appliances.id`.
 * Google `offerId` stays `appliance.id` (stable legacyLocal identifier).
 */
export function getMirroredStorefrontProductId(
  appliance: Pick<Appliance, 'id'>,
): string {
  return appliance.id
}

/** Storefront deep link for asu-frontend (`/products/[id]`). */
export function buildStorefrontProductUrl(
  storefrontBaseUrl: string,
  productId: string,
): string {
  const base = storefrontBaseUrl.replace(/\/$/, '')
  return `${base}/products/${productId}`
}

/** Storefront-visible listing: Listed lifecycle + Published appliance status. */
export function isGoogleMerchantStorefrontVisible(
  appliance: Pick<Appliance, 'lifecycle_state' | 'status'>,
): boolean {
  return (
    appliance.lifecycle_state === 'Listed' && appliance.status === 'Published'
  )
}

async function getRefreshToken(): Promise<string | null> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from('store_settings')
    .select('setting_value')
    .eq('setting_key', REFRESH_TOKEN_KEY)
    .maybeSingle()

  if (error) {
    console.error('[google-merchant] Failed to read refresh token:', error.message)
    return null
  }

  const token = data?.setting_value
  return typeof token === 'string' && token.length > 0 ? token : null
}

/** Secret-safe check for OAuth refresh token presence in store_settings. */
export async function hasGoogleMerchantRefreshToken(): Promise<boolean> {
  try {
    return (await getRefreshToken()) !== null
  } catch {
    return false
  }
}

export function sanitizeGoogleMerchantDiagnosticError(
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string') return null
  const trimmed = redactSensitiveDiagnosticText(value).trim()
  if (!trimmed) return null
  if (trimmed.length <= MAX_DIAGNOSTIC_ERROR_LENGTH) {
    return trimmed
  }
  return `${trimmed.slice(0, MAX_DIAGNOSTIC_ERROR_LENGTH)}…`
}

/** Non-secret sync diagnostics from store_settings (no live Google calls). */
export async function getGoogleMerchantSyncDiagnostics(): Promise<{
  hasRefreshToken: boolean
  lastSyncedAt: string | null
  lastError: string | null
  serviceClientError: string | null
}> {
  let serviceClientError: string | null = null
  try {
    const supabase = createServiceClient()
    const { data, error } = await supabase
      .from('store_settings')
      .select('setting_key, setting_value')
      .in('setting_key', [
        REFRESH_TOKEN_KEY,
        LAST_SYNCED_AT_KEY,
        LAST_ERROR_KEY,
      ])

    if (error) {
      serviceClientError = buildGoogleMerchantDiagnostic({
        category: 'internal',
        description: 'Could not read Google Merchant store settings.',
      })
      return {
        hasRefreshToken: false,
        lastSyncedAt: null,
        lastError: null,
        serviceClientError,
      }
    }

    const byKey = new Map(
      (data ?? []).map((row) => [row.setting_key, row.setting_value]),
    )
    const refresh = byKey.get(REFRESH_TOKEN_KEY)
    const hasRefreshToken =
      typeof refresh === 'string' && refresh.trim().length > 0

    const lastSyncedRaw = byKey.get(LAST_SYNCED_AT_KEY)
    const lastSyncedAt =
      typeof lastSyncedRaw === 'string' && lastSyncedRaw.trim().length > 0
        ? lastSyncedRaw.trim()
        : null

    const lastError = sanitizeGoogleMerchantDiagnosticError(
      byKey.get(LAST_ERROR_KEY),
    )

    return {
      hasRefreshToken,
      lastSyncedAt,
      lastError,
      serviceClientError: null,
    }
  } catch {
    serviceClientError = buildGoogleMerchantDiagnostic({
      category: 'internal',
      description: 'Could not read Google Merchant store settings.',
    })
    return {
      hasRefreshToken: false,
      lastSyncedAt: null,
      lastError: null,
      serviceClientError,
    }
  }
}

/**
 * Stores a new refresh token when provided. Preserves an existing token when
 * Google omits refresh_token on re-authorization.
 */
export async function persistGoogleMerchantRefreshToken(
  refreshToken: string | undefined | null,
): Promise<{ ok: true; storedNewToken: boolean } | { ok: false; message: string }> {
  const incoming =
    typeof refreshToken === 'string' && refreshToken.trim().length > 0
      ? refreshToken.trim()
      : null

  try {
    const supabase = createServiceClient()

    if (incoming) {
      const { error } = await supabase.from('store_settings').upsert(
        {
          setting_key: REFRESH_TOKEN_KEY,
          setting_value: incoming,
        },
        { onConflict: 'setting_key' },
      )
      if (error) {
        return { ok: false, message: 'Failed to save refresh token.' }
      }
      return { ok: true, storedNewToken: true }
    }

    const existing = await getRefreshToken()
    if (existing) {
      return { ok: true, storedNewToken: false }
    }

    return {
      ok: false,
      message:
        'Google did not return a refresh token and none is stored. Revoke app access in your Google Account, then reconnect with consent.',
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to persist refresh token.'
    return { ok: false, message }
  }
}

export async function exchangeGoogleOAuthAuthorizationCode(
  code: string,
): Promise<
  | { ok: true; refreshToken?: string }
  | { ok: false; message: string }
> {
  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  const redirectUri = process.env.GOOGLE_REDIRECT_URI

  if (!clientId || !clientSecret || !redirectUri) {
    return {
      ok: false,
      message: 'Google OAuth is not configured on this server.',
    }
  }

  try {
    const response = await oauthMerchantFetch(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      },
    )

    const tokens = (await response.json()) as {
      refresh_token?: string
      access_token?: string
      error?: string
      error_description?: string
    }

    if (!response.ok || tokens.error) {
      const classified = classifyGoogleHttpFailure(
        response.ok ? 400 : response.status,
        tokens.error_description ?? tokens.error,
      )
      return {
        ok: false,
        message: buildGoogleMerchantDiagnostic({
          category: classified.category,
          description: classified.description,
          httpStatus: response.ok ? 400 : response.status,
        }),
      }
    }

    return { ok: true, refreshToken: tokens.refresh_token }
  } catch (error) {
    const description =
      error instanceof Error
        ? error.message
        : 'Google authorization code exchange failed.'
    const category: GoogleMerchantErrorCategory =
      description.includes('timed out') || description.includes('budget')
        ? 'timeout'
        : 'network'
    return {
      ok: false,
      message: buildGoogleMerchantDiagnostic({ category, description }),
    }
  }
}

async function getAccessToken(
  refreshToken: string,
  config: MerchantConfig,
  budget: MerchantSyncBudget,
): Promise<string | null> {
  const response = await syncMerchantFetch(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    },
    budget,
  )

  const tokens = (await response.json()) as {
    access_token?: string
    error?: string
    error_description?: string
  }

  if (!response.ok || tokens.error || !tokens.access_token) {
    const classified = classifyGoogleHttpFailure(
      response.status,
      tokens.error_description ?? tokens.error,
    )
    console.error(
      '[google-merchant] Token refresh failed:',
      buildGoogleMerchantDiagnostic({
        category: classified.category,
        description: classified.description,
        httpStatus: response.status,
      }),
    )
    return null
  }

  return tokens.access_token
}

function mapCondition(condition: Appliance['condition']): 'NEW' | 'USED' {
  return condition === 'New' ? 'NEW' : 'USED'
}

function mapPrice(
  appliance: Appliance,
  config: MerchantConfig,
): { amountMicros: string; currencyCode: string } {
  return {
    amountMicros: String(Math.round(Number(appliance.price) * 1_000_000)),
    currencyCode: config.currencyCode,
  }
}

/** Product resource id for legacyLocal offers: local~contentLanguage~feedLabel~offerId */
export function buildLegacyLocalProductId(
  config: Pick<MerchantConfig, 'contentLanguage' | 'feedLabel'>,
  offerId: string,
): string {
  return `local~${config.contentLanguage}~${config.feedLabel}~${offerId}`
}

export function mapApplianceToProductInput(
  appliance: Appliance,
  imageLink: string,
  availability: GoogleMerchantAvailability,
  config: MerchantConfig,
): MerchantProductInput {
  const description =
    appliance.description_long?.trim() ||
    `${appliance.brand} ${appliance.title}`.trim()

  const productId = getMirroredStorefrontProductId(appliance)

  return {
    offerId: appliance.id,
    contentLanguage: config.contentLanguage,
    feedLabel: config.feedLabel,
    legacyLocal: true,
    productAttributes: {
      title: appliance.title,
      description,
      link: buildStorefrontProductUrl(config.storefrontBaseUrl, productId),
      imageLink,
      price: mapPrice(appliance, config),
      availability,
      condition: mapCondition(appliance.condition),
      brand: appliance.brand || 'Unknown',
      includedDestinations: LOCAL_INCLUDED_DESTINATIONS,
      excludedDestinations: ONLINE_EXCLUDED_DESTINATIONS,
    },
  }
}

export function mapApplianceToLocalInventoryInput(
  appliance: Appliance,
  availability: GoogleMerchantAvailability,
  config: MerchantConfig,
): LocalInventoryInput {
  return {
    storeCode: config.storeCode,
    localInventoryAttributes: {
      price: mapPrice(appliance, config),
      availability,
    },
  }
}

/** Catalog fields reflected in `mapApplianceToProductInput` (excludes image/availability). */
export function haveMerchantCatalogFieldsChanged(
  before: Appliance,
  after: Appliance,
): boolean {
  return (
    before.title !== after.title ||
    before.brand !== after.brand ||
    before.price !== after.price ||
    before.condition !== after.condition ||
    (before.description_long ?? null) !== (after.description_long ?? null)
  )
}

export type GooglePrimaryImageLookupResult =
  | { status: 'ok'; url: string | null }
  | { status: 'lookup_failed' }

export function primaryImageChangedForGoogle(
  prev: GooglePrimaryImageLookupResult,
  next: GooglePrimaryImageLookupResult,
): boolean {
  if (prev.status !== 'ok' || next.status !== 'ok') {
    return false
  }
  return prev.url !== next.url
}

async function getPrimaryImageLink(applianceId: string): Promise<string | null> {
  const supabase = createServiceClient()

  const { data: applianceImage, error: applianceImageError } = await supabase
    .from('appliance_images')
    .select('photo_url')
    .eq('appliance_id', applianceId)
    .order('sort_order', { ascending: true })
    .limit(1)
    .maybeSingle()

  if (applianceImageError) {
    console.error(
      '[google-merchant] Failed to read appliance_images:',
      applianceImageError.message,
    )
  } else if (applianceImage?.photo_url) {
    return String(applianceImage.photo_url)
  }

  const { data: productImage, error: productImageError } = await supabase
    .from('product_images')
    .select('photo_url')
    .eq('product_id', applianceId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  if (productImageError) {
    console.error(
      '[google-merchant] Failed to read product_images:',
      productImageError.message,
    )
    return null
  }

  return productImage?.photo_url ? String(productImage.photo_url) : null
}

async function insertProductInput(
  accessToken: string,
  body: MerchantProductInput,
  config: MerchantConfig,
  budget: MerchantSyncBudget,
): Promise<
  | { ok: true }
  | { ok: false; diagnostic: string; httpStatus?: number }
> {
  const dataSource = `accounts/${config.merchantId}/dataSources/${config.dataSourceId}`
  const url = new URL(
    `https://merchantapi.googleapis.com/products/v1/accounts/${config.merchantId}/productInputs:insert`,
  )
  url.searchParams.set('dataSource', dataSource)

  const response = await syncMerchantFetch(
    url.toString(),
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    budget,
  )

  if (!response.ok) {
    let hint: string | undefined
    try {
      const errorBody = (await response.json()) as { error?: { message?: string } }
      hint = errorBody.error?.message
    } catch {
      // ignore raw body
    }
    const classified = classifyGoogleHttpFailure(response.status, hint)
    return {
      ok: false,
      httpStatus: response.status,
      diagnostic: buildGoogleMerchantDiagnostic({
        category: classified.category,
        description: classified.description,
        httpStatus: response.status,
      }),
    }
  }

  return { ok: true }
}

async function insertLocalInventory(
  accessToken: string,
  productId: string,
  body: LocalInventoryInput,
  config: MerchantConfig,
  budget: MerchantSyncBudget,
): Promise<
  | { ok: true }
  | { ok: false; diagnostic: string; httpStatus?: number }
> {
  const parent = `accounts/${config.merchantId}/products/${productId}`
  const url = `https://merchantapi.googleapis.com/inventories/v1/${parent}/localInventories:insert`

  const response = await syncMerchantFetch(
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    budget,
  )

  if (!response.ok) {
    let hint: string | undefined
    try {
      const errorBody = (await response.json()) as { error?: { message?: string } }
      hint = errorBody.error?.message
    } catch {
      // ignore raw body
    }
    const classified = classifyGoogleHttpFailure(response.status, hint)
    return {
      ok: false,
      httpStatus: response.status,
      diagnostic: buildGoogleMerchantDiagnostic({
        category: classified.category,
        description: classified.description,
        httpStatus: response.status,
      }),
    }
  }

  return { ok: true }
}

async function recordSyncOutcome(
  success: boolean,
  detail: string,
): Promise<void> {
  try {
    const supabase = createServiceClient()
    const now = new Date().toISOString()
    const safeDetail =
      sanitizeGoogleMerchantDiagnosticError(detail) ??
      buildGoogleMerchantDiagnostic({
        category: 'internal',
        description: 'Google Merchant sync failed.',
      })
    const rows = success
      ? [
          { setting_key: LAST_SYNCED_AT_KEY, setting_value: now },
          { setting_key: LAST_ERROR_KEY, setting_value: '' },
        ]
      : [{ setting_key: LAST_ERROR_KEY, setting_value: safeDetail }]

    const { error } = await supabase.from('store_settings').upsert(rows, {
      onConflict: 'setting_key',
    })

    if (error) {
      console.error('[google-merchant] Failed to record sync outcome:', error.message)
    }
  } catch (error) {
    console.error('[google-merchant] Failed to record sync outcome:', error)
  }
}

export type StorefrontVisibilityState = Pick<
  Appliance,
  'lifecycle_state' | 'status'
>

export type GoogleMerchantVisibilitySyncAction =
  | 'none'
  | 'in_stock'
  | 'out_of_stock'
  | 'update'

export type GoogleMerchantVisibilitySyncPlan = {
  action: GoogleMerchantVisibilitySyncAction
}

/**
 * Canonical sync decision from storefront visibility (Listed + Published).
 * Use this for inventory hooks; do not duplicate visibility rules in callers.
 */
export function planGoogleMerchantSyncFromStorefrontVisibility(
  before: StorefrontVisibilityState,
  after: StorefrontVisibilityState,
  relevantContentChanged = false,
): GoogleMerchantVisibilitySyncPlan {
  const beforeVisible = isGoogleMerchantStorefrontVisible(before)
  const afterVisible = isGoogleMerchantStorefrontVisible(after)

  if (!beforeVisible && afterVisible) {
    return { action: 'in_stock' }
  }
  if (beforeVisible && !afterVisible) {
    return { action: 'out_of_stock' }
  }
  if (beforeVisible && afterVisible && relevantContentChanged) {
    return { action: 'update' }
  }
  return { action: 'none' }
}

/**
 * Status-only helper for callers without lifecycle context (deprecated for hooks).
 * Prefer {@link planGoogleMerchantSyncFromStorefrontVisibility}.
 */
export function resolveGoogleMerchantAvailabilityForStatusChange(
  prevStatus: ApplianceStatus | null,
  nextStatus: ApplianceStatus | null,
): GoogleMerchantAvailability | null {
  if (nextStatus === 'Published' && prevStatus !== 'Published') {
    return 'IN_STOCK'
  }
  if (prevStatus === 'Published' && nextStatus !== 'Published') {
    return 'OUT_OF_STOCK'
  }
  return null
}

async function applianceMatchesAvailabilityIntent(
  applianceId: string,
  availability: GoogleMerchantAvailability,
): Promise<boolean> {
  const current = await getApplianceById(applianceId)
  if (!current) {
    return false
  }
  const visible = isGoogleMerchantStorefrontVisible(current)
  return availability === 'IN_STOCK' ? visible : !visible
}

function configurationSkipReason(missing: MerchantEnvKey[]): string {
  return buildGoogleMerchantDiagnostic({
    category: 'configuration',
    description:
      missing.length > 0
        ? `Missing Google Merchant configuration: ${missing.join(', ')}`
        : 'Google Merchant configuration is incomplete.',
  })
}

type SnapshotGuard = (appliance: Appliance) => boolean

async function syncApplianceToGoogle(
  applianceId: string,
  availability: GoogleMerchantAvailability,
  approveSnapshot?: SnapshotGuard,
): Promise<GoogleMerchantSyncResult> {
  const syncBudget = new MerchantSyncBudget()
  const config = getMerchantConfig()
  if (!config) {
    const { missing } = getMerchantEnvStatus()
    const reason = configurationSkipReason(missing)
    console.error('[google-merchant]', reason)
    await recordSyncOutcome(false, reason)
    return { synced: false, reason }
  }

  const refreshToken = await getRefreshToken()
  if (!refreshToken) {
    const reason = buildGoogleMerchantDiagnostic({
      category: 'configuration',
      description:
        'Google Merchant sync requires an OAuth refresh token in store settings.',
    })
    console.error('[google-merchant]', reason)
    return { synced: false, reason }
  }

  let accessToken: string | null = null
  try {
    accessToken = await getAccessToken(refreshToken, config, syncBudget)
  } catch (error) {
    const description =
      error instanceof Error ? error.message : 'Could not obtain access token.'
    const category: GoogleMerchantErrorCategory = description.includes('budget')
      ? 'timeout'
      : description.includes('timed out')
        ? 'timeout'
        : 'network'
    const reason = buildGoogleMerchantDiagnostic({ category, description })
    await recordSyncOutcome(false, reason)
    return { synced: false, reason }
  }

  if (!accessToken) {
    const reason = buildGoogleMerchantDiagnostic({
      category: 'authentication',
      description: 'Could not obtain Google access token for synchronization.',
    })
    await recordSyncOutcome(false, reason)
    return { synced: false, reason }
  }

  const appliance = await getApplianceById(applianceId)
  if (!appliance) {
    const reason = buildGoogleMerchantDiagnostic({
      category: 'not_found',
      description: `Appliance ${applianceId} was not found for Google synchronization.`,
    })
    console.error('[google-merchant]', reason)
    return { synced: false, reason }
  }

  if (
    availability === 'IN_STOCK' &&
    !isGoogleMerchantStorefrontVisible(appliance)
  ) {
    const reason = buildGoogleMerchantDiagnostic({
      category: 'validation',
      description:
        'IN_STOCK sync requires Listed lifecycle with Published status.',
    })
    console.error('[google-merchant]', reason)
    return { synced: false, reason }
  }

  // Validate the same row used to build both outgoing requests.
  if (approveSnapshot && !approveSnapshot(appliance)) {
    return { synced: false, reason: 'Listing no longer matches the approved snapshot.' }
  }

  const googleProductId = buildLegacyLocalProductId(config, appliance.id)
  const localInventoryInput = mapApplianceToLocalInventoryInput(
    appliance,
    availability,
    config,
  )

  if (availability === 'OUT_OF_STOCK') {
    if (isGoogleMerchantStorefrontVisible(appliance)) {
      const reason = buildGoogleMerchantDiagnostic({
        category: 'stale_state',
        description:
          'Appliance is still storefront-visible; OUT_OF_STOCK sync was not sent.',
      })
      return { synced: false, reason }
    }

    let localResult:
      | { ok: true }
      | { ok: false; diagnostic: string; httpStatus?: number }
    try {
      localResult = await insertLocalInventory(
        accessToken,
        googleProductId,
        localInventoryInput,
        config,
        syncBudget,
      )
    } catch (error) {
      const description =
        error instanceof Error ? error.message : 'Local inventory update failed.'
      const category: GoogleMerchantErrorCategory = description.includes('budget')
        ? 'timeout'
        : 'network'
      const reason = buildGoogleMerchantDiagnostic({ category, description })
      await recordSyncOutcome(false, reason)
      return { synced: false, reason }
    }

    if (!localResult.ok) {
      const description =
        localResult.httpStatus === 404
          ? 'No matching Google product for local inventory update; the listing may never have been published to Google.'
          : localResult.diagnostic
      const reason =
        localResult.httpStatus === 404
          ? buildGoogleMerchantDiagnostic({
              category: 'not_found',
              description,
              httpStatus: 404,
            })
          : localResult.diagnostic
      console.error('[google-merchant]', reason)
      await recordSyncOutcome(false, reason)
      return { synced: false, reason }
    }

    if (!(await applianceMatchesAvailabilityIntent(applianceId, 'OUT_OF_STOCK'))) {
      const reason = buildGoogleMerchantDiagnostic({
        category: 'stale_state',
        description:
          'Appliance visibility changed before OUT_OF_STOCK completed; outcome was not recorded.',
      })
      return { synced: false, reason }
    }

    await recordSyncOutcome(true, availability)
    return { synced: true, availability }
  }

  const imageLink = await getPrimaryImageLink(applianceId)
  if (!imageLink) {
    const reason = buildGoogleMerchantDiagnostic({
      category: 'validation',
      description:
        'Cannot publish to Google Merchant without a primary product image.',
    })
    console.error('[google-merchant]', reason)
    await recordSyncOutcome(false, reason)
    return { synced: false, reason }
  }

  const productInput = mapApplianceToProductInput(
    appliance,
    imageLink,
    availability,
    config,
  )

  let productResult:
    | { ok: true }
    | { ok: false; diagnostic: string; httpStatus?: number }
  try {
    productResult = await insertProductInput(
      accessToken,
      productInput,
      config,
      syncBudget,
    )
  } catch (error) {
    const description =
      error instanceof Error ? error.message : 'Product submission failed.'
    const category: GoogleMerchantErrorCategory = description.includes('budget')
      ? 'timeout'
      : 'network'
    const reason = buildGoogleMerchantDiagnostic({ category, description })
    await recordSyncOutcome(false, reason)
    return { synced: false, reason }
  }

  if (!productResult.ok) {
    console.error('[google-merchant]', productResult.diagnostic)
    await recordSyncOutcome(false, productResult.diagnostic)
    return { synced: false, reason: productResult.diagnostic }
  }

  let localResult:
    | { ok: true }
    | { ok: false; diagnostic: string; httpStatus?: number }
  try {
    localResult = await insertLocalInventory(
      accessToken,
      googleProductId,
      localInventoryInput,
      config,
      syncBudget,
    )
  } catch (error) {
    const description =
      error instanceof Error ? error.message : 'Local inventory update failed.'
    const category: GoogleMerchantErrorCategory = description.includes('budget')
      ? 'timeout'
      : 'network'
    const reason = buildGoogleMerchantDiagnostic({ category, description })
    await recordSyncOutcome(false, reason)
    return { synced: false, reason }
  }

  if (!localResult.ok) {
    console.error('[google-merchant]', localResult.diagnostic)
    await recordSyncOutcome(false, localResult.diagnostic)
    return { synced: false, reason: localResult.diagnostic }
  }

  if (!(await applianceMatchesAvailabilityIntent(applianceId, 'IN_STOCK'))) {
    const reason = buildGoogleMerchantDiagnostic({
      category: 'stale_state',
      description:
        'Appliance visibility changed before IN_STOCK completed; outcome was not recorded.',
    })
    return { synced: false, reason }
  }

  await recordSyncOutcome(true, availability)
  return { synced: true, availability }
}

/**
 * Runs a visibility-based plan. Awaited; never throws.
 */
export async function runGoogleMerchantVisibilitySyncPlan(
  applianceId: string,
  plan: GoogleMerchantVisibilitySyncPlan,
): Promise<GoogleMerchantSyncResult | null> {
  try {
    switch (plan.action) {
      case 'none':
        return null
      case 'in_stock':
        return await syncApplianceToGoogle(applianceId, 'IN_STOCK')
      case 'out_of_stock':
        return await syncApplianceToGoogle(applianceId, 'OUT_OF_STOCK')
      case 'update':
        return await syncGoogleMerchantOnPublishedUpdate(applianceId)
    }
  } catch (error) {
    const description =
      error instanceof Error
        ? error.message
        : 'Unexpected Google Merchant sync failure.'
    const reason = buildGoogleMerchantDiagnostic({
      category: 'internal',
      description,
    })
    console.error('[google-merchant] Unexpected error:', reason)
    await recordSyncOutcome(false, reason)
    return { synced: false, reason }
  }
}

/**
 * Status-driven sync (publish, unpublish, sell). Awaited; never throws.
 * Callers must await and ignore failures so inventory mutations still succeed.
 */
export async function syncGoogleMerchantOnStatusChange(
  applianceId: string,
  prevStatus: ApplianceStatus | null,
  nextStatus: ApplianceStatus | null,
  options?: GoogleMerchantStatusChangeOptions,
): Promise<GoogleMerchantSyncResult> {
  try {
    if (options?.skipSync) {
      return {
        synced: false,
        reason: 'Google Merchant sync skipped by caller.',
      }
    }

    const availability = resolveGoogleMerchantAvailabilityForStatusChange(
      prevStatus,
      nextStatus,
    )
    if (!availability) {
      return {
        synced: false,
        reason: 'No Google Merchant sync required for this transition.',
      }
    }

    return await syncApplianceToGoogle(applianceId, availability)
  } catch (error) {
    const description =
      error instanceof Error
        ? error.message
        : 'Unexpected Google Merchant sync failure.'
    const reason = buildGoogleMerchantDiagnostic({
      category: 'internal',
      description,
    })
    console.error('[google-merchant] Unexpected error:', reason)
    await recordSyncOutcome(false, reason)
    return { synced: false, reason }
  }
}

/**
 * Product/content refresh while remaining published on the storefront.
 * Awaited; never throws.
 */
export async function syncGoogleMerchantOnPublishedUpdate(
  applianceId: string,
  approveSnapshot?: SnapshotGuard,
): Promise<GoogleMerchantSyncResult> {
  try {
    const appliance = await getApplianceById(applianceId)
    if (!appliance) {
      return {
        synced: false,
        reason: `Google Merchant sync skipped: appliance ${applianceId} not found.`,
      }
    }

    if (!isGoogleMerchantStorefrontVisible(appliance)) {
      return {
        synced: false,
        reason:
          'No Google Merchant sync required: appliance is not storefront-visible.',
      }
    }

    return await syncApplianceToGoogle(applianceId, 'IN_STOCK', approveSnapshot)
  } catch (error) {
    const description =
      error instanceof Error
        ? error.message
        : 'Unexpected Google Merchant sync failure.'
    const reason = buildGoogleMerchantDiagnostic({
      category: 'internal',
      description,
    })
    console.error('[google-merchant] Unexpected error:', reason)
    await recordSyncOutcome(false, reason)
    return { synced: false, reason }
  }
}
