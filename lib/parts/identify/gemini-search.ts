import type { CatalogHit, ProviderSearchResult } from './types'
import { PARTS_SEARCH_CONFIGURATION_MESSAGE } from './types'
import { isPublicHttpUrl } from './text'
import {
  isSupplierHost,
  supplierSiteQuery,
  suppliersForSearch,
} from './suppliers'

const MODEL = 'gemini-2.5-flash'
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`
const MAX_HITS = 12

/**
 * Catalog search adapter. Gemini Google Search returns source pages only.
 * A licensed catalog can replace this module; the parts form only calls
 * POST /api/parts/identify.
 */
export function isPartsSearchConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY)
}

export function groundingHits(body: unknown): CatalogHit[] {
  const hits: CatalogHit[] = []
  const seen = new Set<string>()

  const add = (url: unknown, title: unknown) => {
    if (hits.length >= MAX_HITS) return
    if (typeof url !== 'string' || !isPublicHttpUrl(url)) return
    const key = url.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    const label = typeof title === 'string' ? title.trim() : ''
    hits.push({ url, title: label || url })
  }

  const visit = (value: unknown) => {
    if (hits.length >= MAX_HITS || value == null || typeof value !== 'object') return
    const record = value as Record<string, unknown>
    const web = record.web
    if (web != null && typeof web === 'object') {
      const page = web as Record<string, unknown>
      add(page.uri ?? page.url, page.title)
    }
    if (record.type === 'url_citation') add(record.url, record.title)
    for (const child of Object.values(record)) {
      if (Array.isArray(child)) {
        for (const item of child) visit(item)
      } else if (child != null && typeof child === 'object') {
        visit(child)
      }
    }
  }

  visit(body)
  return hits
}

function searchPrompt(query: string, names: string[]): string {
  return [
    'Search these supplier catalogs for a product page or a model parts diagram.',
    `Suppliers: ${names.join(', ')}.`,
    'Prefer a direct product or diagram page over a search-results page.',
    'Include a discontinued product page when it identifies the part.',
    'Do not invent a part number, a replacement number, or a page address.',
    `Query: ${query}`,
  ].join('\n')
}

export function catalogHits(hits: CatalogHit[]): CatalogHit[] {
  return hits.filter((hit) => isSupplierHost(hit.url)).slice(0, MAX_HITS)
}

async function resolveCatalogUrl(start: string): Promise<string | null> {
  if (!isPublicHttpUrl(start)) return null
  try {
    const response = await fetch(start, {
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: 'text/html,text/plain',
        'User-Agent': 'ASUPartsLookup/1.0',
      },
    })
    const finalUrl = response.url || start
    await response.body?.cancel()
    if (!response.ok || !isPublicHttpUrl(finalUrl)) return null
    return isSupplierHost(finalUrl) ? finalUrl : null
  } catch {
    return null
  }
}

async function resolveCatalogHits(hits: CatalogHit[]): Promise<CatalogHit[]> {
  const resolved = await Promise.all(
    hits.map(async (hit) => {
      const url = await resolveCatalogUrl(hit.url)
      return url ? { url, title: hit.title } : null
    }),
  )
  return catalogHits(
    resolved.filter((hit): hit is CatalogHit => hit != null),
  )
}

async function requestGroundedSearch(
  query: string,
  supplierNames: string[],
  apiKey: string,
): Promise<ProviderSearchResult> {
  try {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      signal: AbortSignal.timeout(20000),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: searchPrompt(query, supplierNames) }] }],
        tools: [{ google_search: {} }],
      }),
    })
    if (!response.ok) {
      return {
        status: 'failed',
        message: `Parts search failed (${response.status}). No catalog results were added.`,
      }
    }
    const body: unknown = await response.json()
    return { status: 'ok', hits: groundingHits(body) }
  } catch {
    return {
      status: 'failed',
      message: 'Parts search could not be reached. No catalog results were added.',
    }
  }
}

export async function searchPartsCatalog(
  query: string,
  options?: { brand?: string | null },
): Promise<ProviderSearchResult> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    return { status: 'unconfigured', message: PARTS_SEARCH_CONFIGURATION_MESSAGE }
  }

  const sources = suppliersForSearch(options?.brand)
  const searched = await requestGroundedSearch(
    supplierSiteQuery(query, sources),
    sources.map((source) => source.name),
    apiKey,
  )
  if (searched.status !== 'ok') return searched
  return { status: 'ok', hits: await resolveCatalogHits(searched.hits) }
}
