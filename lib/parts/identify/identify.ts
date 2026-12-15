import { buildCatalogQuery } from './query'
import { inspectCatalogPage, selectCandidates } from './inspect-source'
import { inspectSupplierPage, supplierShortcuts } from './supplier-page'
import { matchSupplier, normalizeSupplierUrl, supplierRank } from './suppliers'
import type {
  CatalogHit,
  IdentificationResult,
  PageDocument,
  ProviderSearchResult,
  VisualExtraction,
} from './types'
import {
  clueCode,
  inventoryIdentifiers,
  preserveMarking,
} from './text'

export type IdentifyInput = {
  observedMarking: string
  sourceModelNumber: string
  applianceBrand?: string | null
  visual: VisualExtraction | null
  visualError: string | null
}

export type IdentifyDeps = {
  findInventory: (
    identifiers: string[],
  ) => Promise<IdentificationResult['inventoryMatches']>
  searchCatalog: (query: string) => Promise<ProviderSearchResult>
  readPage: (hit: CatalogHit) => Promise<PageDocument | null>
}

function checkedOn(date = new Date()): string {
  return date.toISOString().slice(0, 10)
}

function supplierFields(
  input: IdentifyInput,
  term: string,
  pages: PageDocument[],
  observedIdentifier: string | null,
  component: string,
): Pick<IdentificationResult, 'supplierLinks' | 'supplierShortcuts'> {
  const checkedAt = checkedOn()
  const seen = new Set<string>()
  const supplierLinks = pages.flatMap((page) => {
    const link = inspectSupplierPage({
      page,
      observedIdentifier,
      applianceModel: preserveMarking(input.sourceModelNumber) || null,
      componentType: component || null,
      checkedAt,
    })
    if (!link) return []
    const key = normalizeSupplierUrl(link.url)
    if (seen.has(key)) return []
    seen.add(key)
    return [link]
  })
  supplierLinks.sort(
    (left, right) => supplierRank(left.supplierId) - supplierRank(right.supplierId),
  )
  supplierLinks.splice(8)
  return {
    supplierLinks,
    supplierShortcuts: supplierShortcuts({
      brand: input.applianceBrand ?? null,
      term,
      found: supplierLinks,
    }),
  }
}

function skipMessage(input: IdentifyInput): string | null {
  const model = preserveMarking(input.sourceModelNumber)
  const uncertain = input.visual?.markings.some((marking) => marking.uncertain)
  if (uncertain && !model) {
    return 'The marking in the photo is not clear enough to search, and there is no appliance model to search with.'
  }
  if (input.visual?.componentType && !model) {
    return 'A component type by itself is not enough to search. Add the appliance model or a number from the part.'
  }
  if (model) {
    return 'The appliance model is recorded. Add the kind of part, or a number from the part, to search a catalog. No part number was guessed.'
  }
  return null
}

export async function identifyPart(
  input: IdentifyInput,
  deps: IdentifyDeps,
): Promise<IdentificationResult> {
  const typed = preserveMarking(input.observedMarking)
  const model = preserveMarking(input.sourceModelNumber)
  const markings = input.visual?.markings ?? []
  const keys = inventoryIdentifiers(typed, markings)
  const inventoryMatches = keys.length > 0 ? await deps.findInventory(keys) : []

  const base: IdentificationResult = {
    visual: input.visual,
    visualError: input.visualError,
    inventoryMatches,
    candidates: [],
    supplierLinks: [],
    supplierShortcuts: [],
    providerStatus: 'skipped',
    providerMessage: null,
  }

  const component = input.visual?.componentType?.trim() ?? ''
  const lookupTerm =
    typed ||
    [model, component].filter(Boolean).join(' ').trim()

  if (inventoryMatches.length > 0) {
    return {
      ...base,
      ...supplierFields(input, lookupTerm, [], typed || null, component),
    }
  }

  const clearExtracted = markings.find(
    (marking) =>
      marking.kind === 'possible_identifier' &&
      !marking.uncertain &&
      !marking.text.includes('?'),
  )
  const searchIdentifier =
    typed ||
    (clearExtracted ? preserveMarking(clearExtracted.text) : '') ||
    clueCode(markings) ||
    ''
  const query = buildCatalogQuery({
    observedIdentifier: searchIdentifier || null,
    applianceModel: model || null,
    componentType: component || null,
  })

  const term = searchIdentifier || lookupTerm
  const linksFor = (pages: PageDocument[]) =>
    supplierFields(input, term, pages, searchIdentifier || null, component)

  if (!query) {
    return {
      ...base,
      ...linksFor([]),
      providerMessage: skipMessage(input),
    }
  }

  let searched: ProviderSearchResult
  try {
    searched = await deps.searchCatalog(query)
  } catch {
    return {
      ...base,
      ...linksFor([]),
      providerStatus: 'failed',
      providerMessage: 'Parts search could not be reached. No catalog results were added.',
    }
  }

  if (searched.status !== 'ok') {
    return {
      ...base,
      ...linksFor([]),
      providerStatus: searched.status,
      providerMessage: searched.message,
    }
  }

  if (searched.hits.length === 0) {
    return {
      ...base,
      ...linksFor([]),
      providerStatus: 'ok',
      providerMessage: 'No catalog page confirmed a part number.',
    }
  }

  const mode = searchIdentifier ? 'identifier' : 'model-component'
  const pages = await Promise.all(searched.hits.map((hit) => deps.readPage(hit)))
  const readable = pages.filter((page): page is PageDocument => page != null)
  if (readable.length === 0) {
    return {
      ...base,
      ...linksFor([]),
      providerStatus: 'failed',
      providerMessage:
        'The search returned pages, but none of them could be read. No part number was taken from them.',
    }
  }

  const catalogPages = readable.filter((page) => {
    const source = matchSupplier(page.url)
    return source == null || source.tier !== 'reference'
  })
  const inspected = catalogPages.flatMap((page) =>
    inspectCatalogPage({
      page,
      mode,
      observedIdentifier: searchIdentifier || null,
      applianceModel: model || null,
      componentType: component || null,
    }),
  )
  const candidates = selectCandidates(inspected)
  return {
    ...base,
    ...linksFor(readable),
    candidates,
    providerStatus: 'ok',
    providerMessage:
      candidates.length > 0
        ? null
        : 'No catalog page confirmed a part number or a matching component listing.',
  }
}
