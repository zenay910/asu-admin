/**
 * Shop supplier order. Edit this list to change which sites are searched
 * and the order their links are shown. One Gemini search covers the whole list.
 * Samsung Parts is included only for a Samsung appliance, or when the brand
 * is not known yet.
 */
export type SupplierTier = 'preferred' | 'secondary' | 'reference'

export type SupplierSource = {
  id: string
  name: string
  host: string
  tier: SupplierTier
  /** When set, skip this supplier if a known brand does not match. */
  brand?: string
  searchUrl: (query: string) => string
}

export const SUPPLIER_SOURCES: readonly SupplierSource[] = [
  {
    id: 'reliable-parts',
    name: 'Reliable Parts',
    host: 'reliableparts.com',
    tier: 'preferred',
    searchUrl: (query) =>
      `https://www.reliableparts.com/catalogsearch/result/?q=${encodeURIComponent(query)}`,
  },
  {
    id: 'applianceparts',
    name: 'ApplianceParts.com',
    host: 'applianceparts.com',
    tier: 'preferred',
    searchUrl: (query) =>
      `https://www.applianceparts.com/search?q=${encodeURIComponent(query)}`,
  },
  {
    id: 'sears-partsdirect',
    name: 'Sears PartsDirect',
    host: 'searspartsdirect.com',
    tier: 'preferred',
    searchUrl: (query) =>
      `https://www.searspartsdirect.com/search?q=${encodeURIComponent(query)}`,
  },
  {
    id: 'samsung-parts',
    name: 'Samsung Parts',
    host: 'samsungparts.com',
    tier: 'preferred',
    brand: 'samsung',
    searchUrl: (query) =>
      `https://www.samsungparts.com/search?searchterm=${encodeURIComponent(query)}`,
  },
  {
    id: 'appliancepartspros',
    name: 'AppliancePartsPros',
    host: 'appliancepartspros.com',
    tier: 'secondary',
    searchUrl: (query) =>
      `https://www.appliancepartspros.com/search.aspx?q=${encodeURIComponent(query)}`,
  },
  {
    id: 'ebay',
    name: 'eBay',
    host: 'ebay.com',
    tier: 'reference',
    searchUrl: (query) =>
      `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(query)}`,
  },
]

export function suppliersForSearch(brand: string | null | undefined): SupplierSource[] {
  const normalized = (brand ?? '').trim().toLowerCase()
  return SUPPLIER_SOURCES.filter((source) => {
    if (!source.brand) return true
    if (!normalized) return true
    return normalized.includes(source.brand)
  })
}

export function supplierSiteQuery(base: string, sources: readonly SupplierSource[]): string {
  const sites = sources.map((source) => `site:${source.host}`).join(' OR ')
  return `${base} (${sites})`
}

export function matchSupplier(pageUrl: string): SupplierSource | null {
  let host: string
  try {
    host = new URL(pageUrl).hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return null
  }
  return (
    SUPPLIER_SOURCES.find(
      (source) => host === source.host || host.endsWith(`.${source.host}`),
    ) ?? null
  )
}

/** Preferred and secondary catalog pages. Marketplace listings are not catalog evidence. */
export function isPreferredCatalogHost(pageUrl: string): boolean {
  const source = matchSupplier(pageUrl)
  return source != null && source.tier !== 'reference'
}

export function isSupplierHost(pageUrl: string): boolean {
  return matchSupplier(pageUrl) != null
}

export function isDirectSupplierPage(pageUrl: string): boolean {
  try {
    const url = new URL(pageUrl)
    const path = url.pathname.toLowerCase()
    if (
      path.includes('/search') ||
      path.includes('catalogsearch/result') ||
      path.includes('/sch/')
    ) {
      return false
    }
    return true
  } catch {
    return false
  }
}

export function normalizeSupplierUrl(value: string): string {
  try {
    const url = new URL(value)
    url.hash = ''
    const path = url.pathname.replace(/\/+$/, '') || '/'
    return `${url.protocol}//${url.hostname.toLowerCase()}${path}${url.search}`
  } catch {
    return value.trim().toLowerCase()
  }
}

export function supplierRank(supplierId: string | null): number {
  const index = SUPPLIER_SOURCES.findIndex((source) => source.id === supplierId)
  return index === -1 ? SUPPLIER_SOURCES.length : index
}
