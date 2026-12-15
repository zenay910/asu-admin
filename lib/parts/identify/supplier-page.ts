import { readCatalogPage } from './fetch-page'
import type { PageDocument, SupplierLink, SupplierLinkSupport } from './types'
import { findExactToken, isPublicHttpUrl, sameIdentifier } from './text'
import {
  isDirectSupplierPage,
  matchSupplier,
  normalizeSupplierUrl,
  supplierRank,
  suppliersForSearch,
  type SupplierSource,
} from './suppliers'

const PART_TOKEN = String.raw`[A-Za-z0-9](?:[A-Za-z0-9./-]{0,38}[A-Za-z0-9])?`

export type SupplierPageInput = {
  page: PageDocument
  observedIdentifier: string | null
  applianceModel: string | null
  componentType: string | null
  checkedAt: string
}

function acceptedToken(token: string | undefined): string | null {
  if (!token || token.length < 3 || token.length > 40 || !/\d/.test(token)) return null
  return token
}

function firstLabeled(text: string, label: string): string | null {
  const match = new RegExp(
    String.raw`${label}\s*[:#-]?\s*(${PART_TOKEN})`,
    'i',
  ).exec(text)
  return acceptedToken(match?.[1])
}

function labeledNumbers(text: string): string[] {
  const re = new RegExp(
    String.raw`(?:(?:manufacturer(?:'s)?|mfg|oem)\s+)?part\s*(?:number|no\.?|#)\s*[:#-]?\s*(${PART_TOKEN})`,
    'gi',
  )
  const found: string[] = []
  for (const match of text.matchAll(re)) {
    const token = acceptedToken(match[1])
    if (!token || found.some((row) => sameIdentifier(row, token))) continue
    found.push(token)
  }
  return found
}

function manufacturerNumber(text: string): string | null {
  return (
    firstLabeled(
      text,
      String.raw`(?:manufacturer(?:'s)?|mfg|oem)\s+part\s*(?:number|no\.?|#)`,
    ) ||
    firstLabeled(text, String.raw`part\s*(?:number|no\.?|#)`)
  )
}

function catalogNumber(text: string): string | null {
  return firstLabeled(
    text,
    String.raw`(?:item|sku|catalog|stock)\s*(?:number|no\.?|#|id)?`,
  )
}

function explicitAvailability(text: string): { label: string; discontinued: boolean } | null {
  if (/\bdiscontinued\b|\bno longer available\b|\bobsolete\b/i.test(text)) {
    return { label: 'Discontinued', discontinued: true }
  }
  if (/\bback\s?ordered\b/i.test(text)) return { label: 'Backordered', discontinued: false }
  if (/\bout of stock\b|\bnot available\b|\bunavailable\b/i.test(text)) {
    return { label: 'Out of stock', discontinued: false }
  }
  if (/\bin stock\b|\bavailable to ship\b/i.test(text)) {
    return { label: 'In stock', discontinued: false }
  }
  return null
}

function isDiagram(text: string, model: string | null): boolean {
  if (!model || !findExactToken(text, model)) return false
  return /parts diagram|exploded view|schematic|parts list/i.test(text)
}

function replacesObserved(text: string, observed: string): boolean {
  const token = findExactToken(text, observed)
  if (!token) return false
  return new RegExp(
    String.raw`(?:replaces|replacement for|supersedes|substitute for)\s*[:#-]?\s*${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
    'i',
  ).test(text)
}

function shownNumberReplacesAnother(text: string, shown: string): boolean {
  const token = findExactToken(text, shown)
  if (!token) return false
  return new RegExp(
    String.raw`${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\s+(?:replaces|supersedes)\s+[:#-]?\s*${PART_TOKEN}`,
    'i',
  ).test(text)
}

function baseLink(
  page: PageDocument,
  source: SupplierSource,
  checkedAt: string,
  fields: Pick<
    SupplierLink,
    | 'support'
    | 'numberShown'
    | 'manufacturerPartNumber'
    | 'supplierCatalogId'
    | 'availability'
    | 'discontinued'
  >,
): SupplierLink {
  return {
    url: page.url,
    supplierId: source.id,
    supplierName: source.name,
    kind: 'found',
    checkedAt: fields.availability ? checkedAt : null,
    ...fields,
  }
}

export function inspectSupplierPage(input: SupplierPageInput): SupplierLink | null {
  const source = matchSupplier(input.page.url)
  if (!source || !isDirectSupplierPage(input.page.url)) return null
  const text = input.page.text
  if (!text.trim()) return null

  const observed = input.observedIdentifier?.trim() ?? ''
  const observedToken = observed ? findExactToken(text, observed) : null
  const availability = explicitAvailability(text)
  const manufacturer = manufacturerNumber(text)
  const catalog = catalogNumber(text)
  const supplierCatalogId =
    catalog && (!manufacturer || !sameIdentifier(catalog, manufacturer)) ? catalog : null

  if (source.tier === 'reference') {
    if (!observedToken) return null
    return baseLink(input.page, source, input.checkedAt, {
      support: 'photo-reference',
      numberShown: observedToken,
      manufacturerPartNumber: null,
      supplierCatalogId: null,
      availability: availability?.label ?? null,
      discontinued: availability?.discontinued ?? false,
    })
  }

  const diagram = isDiagram(text, input.applianceModel)
  let support: SupplierLinkSupport | null = null
  if (
    observedToken &&
    replacesObserved(text, observed) &&
    manufacturer &&
    !sameIdentifier(manufacturer, observedToken)
  ) {
    support = 'replacement'
  } else if (
    observedToken &&
    manufacturer &&
    sameIdentifier(manufacturer, observedToken) &&
    shownNumberReplacesAnother(text, observedToken)
  ) {
    support = 'replacement'
  } else if (observedToken && manufacturer && sameIdentifier(manufacturer, observedToken)) {
    support = 'original'
  } else if (diagram) {
    support = 'diagram'
  } else if (
    !observedToken &&
    input.applianceModel &&
    findExactToken(text, input.applianceModel) &&
    input.componentType &&
    new RegExp(
      input.componentType.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i',
    ).test(text) &&
    labeledNumbers(text).length === 1 &&
    manufacturer
  ) {
    support = 'original'
  } else if (observedToken && availability?.discontinued) {
    support = 'original'
  }

  if (!support) return null

  const manufacturerPartNumber =
    support === 'replacement' || (support === 'original' && !observedToken)
      ? manufacturer
      : manufacturer && observedToken && sameIdentifier(manufacturer, observedToken)
        ? manufacturer
        : null
  const numberShown =
    manufacturerPartNumber ??
    (support === 'diagram' ? supplierCatalogId : null) ??
    (support === 'original' && availability?.discontinued ? observedToken : null) ??
    supplierCatalogId
  return baseLink(input.page, source, input.checkedAt, {
    support,
    numberShown,
    manufacturerPartNumber,
    supplierCatalogId,
    availability: availability?.label ?? null,
    discontinued: availability?.discontinued ?? false,
  })
}

export function supplierShortcuts(input: {
  brand: string | null
  term: string
  found: SupplierLink[]
}): SupplierLink[] {
  const term = input.term.trim()
  if (!term) return []
  const covered = new Set(input.found.map((link) => link.supplierId).filter(Boolean))
  return suppliersForSearch(input.brand)
    .filter((source) => !covered.has(source.id))
    .map((source) => ({
      url: source.searchUrl(term),
      supplierId: source.id,
      supplierName: source.name,
      kind: 'shortcut' as const,
      support: null,
      numberShown: null,
      manufacturerPartNumber: null,
      supplierCatalogId: null,
      availability: null,
      checkedAt: null,
      discontinued: false,
    }))
}

export async function linkFromPastedUrl(
  rawUrl: string,
  context: { observedIdentifier?: string | null; applianceModel?: string | null } = {},
): Promise<{ ok: true; link: SupplierLink } | { ok: false; error: string }> {
  const url = rawUrl.trim()
  if (!isPublicHttpUrl(url)) {
    return { ok: false, error: 'Enter a public http or https supplier URL.' }
  }
  const source = matchSupplier(url)
  const checkedAt = new Date().toISOString().slice(0, 10)
  const page = await readCatalogPage(url)
  const verified = page
    ? inspectSupplierPage({
        page,
        observedIdentifier: context.observedIdentifier ?? null,
        applianceModel: context.applianceModel ?? null,
        componentType: null,
        checkedAt,
      })
    : null
  if (verified) {
    return { ok: true, link: { ...verified, kind: 'manual' } }
  }
  let supplierName = source?.name ?? ''
  if (!supplierName) {
    try {
      supplierName = new URL(url).hostname.replace(/^www\./, '')
    } catch {
      supplierName = 'Saved link'
    }
  }
  return {
    ok: true,
    link: {
      url,
      supplierId: source?.id ?? null,
      supplierName,
      kind: 'manual',
      support: null,
      numberShown: null,
      manufacturerPartNumber: null,
      supplierCatalogId: null,
      availability: null,
      checkedAt: null,
      discontinued: false,
    },
  }
}

const SUPPORTS = new Set(['original', 'replacement', 'diagram', 'photo-reference'])
const KINDS = new Set(['found', 'manual', 'shortcut'])

export function parseSupplierLinks(raw: unknown): SupplierLink[] {
  if (!Array.isArray(raw)) return []
  const links: SupplierLink[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    if (links.length >= 20 || entry == null || typeof entry !== 'object') continue
    const row = entry as Record<string, unknown>
    if (typeof row.url !== 'string' || !isPublicHttpUrl(row.url)) continue
    const key = normalizeSupplierUrl(row.url)
    if (seen.has(key)) continue
    seen.add(key)
    const kind = KINDS.has(String(row.kind)) ? (row.kind as SupplierLink['kind']) : 'manual'
    const support = SUPPORTS.has(String(row.support))
      ? (row.support as SupplierLink['support'])
      : null
    const text = (value: unknown, max: number) =>
      typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null
    links.push({
      url: row.url.trim().slice(0, 500),
      supplierId: text(row.supplierId, 40),
      supplierName: text(row.supplierName, 80) ?? 'Saved link',
      kind,
      support,
      numberShown: text(row.numberShown, 40),
      manufacturerPartNumber: text(row.manufacturerPartNumber, 40),
      supplierCatalogId: text(row.supplierCatalogId, 40),
      availability: text(row.availability, 40),
      checkedAt: text(row.checkedAt, 10),
      discontinued: row.discontinued === true,
    })
  }
  return links
}

export function mergeSupplierLinks(
  existing: SupplierLink[],
  found: SupplierLink[],
): SupplierLink[] {
  const merged: SupplierLink[] = []
  const seen = new Set<string>()
  const push = (link: SupplierLink) => {
    const key = normalizeSupplierUrl(link.url)
    if (!key || seen.has(key)) return
    seen.add(key)
    merged.push(link)
  }
  for (const link of existing) push(link)
  for (const link of found) push(link)
  return merged.sort((left, right) => {
    const rank = supplierRank(left.supplierId) - supplierRank(right.supplierId)
    if (rank !== 0) return rank
    return left.url.localeCompare(right.url)
  })
}
