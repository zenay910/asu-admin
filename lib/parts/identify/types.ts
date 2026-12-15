export type MarkingKind =
  | 'possible_identifier'
  | 'logo'
  | 'casting'
  | 'housing'
  | 'supplier_code'
  | 'other'

export type ExtractedMarking = {
  text: string
  kind: MarkingKind
  uncertain: boolean
  uncertaintyNote: string | null
}

export type VisualExtraction = {
  markings: ExtractedMarking[]
  componentType: string | null
  componentTypeNote: string | null
}

export type InventoryMatchOn =
  | 'part_number'
  | 'observed_marking'
  | 'replacement_part_number'

export type InventoryMatch = {
  id: string
  partNumber: string | null
  name: string
  quantityOnHand: number
  matchedOn: InventoryMatchOn
  matchedIdentifier: string
}

export type CatalogCandidate = {
  sourceUrl: string
  sourceTitle: string
  why: string
  distinguishingDetail: string | null
  originalPartNumber: string | null
  replacementPartNumber: string | null
  manufacturer: string | null
  name: string | null
  componentType: string | null
  compatibleModels: string[]
}

export type CatalogHit = {
  url: string
  title: string
}

export type SupplierLinkSupport = 'original' | 'replacement' | 'diagram' | 'photo-reference'

export type SupplierLinkKind = 'found' | 'manual' | 'shortcut'

/** A supplier page or a hand-entered URL. Shortcuts are searches, not found listings. */
export type SupplierLink = {
  url: string
  supplierId: string | null
  supplierName: string
  kind: SupplierLinkKind
  support: SupplierLinkSupport | null
  numberShown: string | null
  manufacturerPartNumber: string | null
  supplierCatalogId: string | null
  availability: string | null
  checkedAt: string | null
  discontinued: boolean
}

export type PageDocument = {
  url: string
  title: string
  text: string
}

export type ProviderSearchResult =
  | { status: 'ok'; hits: CatalogHit[] }
  | { status: 'unconfigured'; message: string }
  | { status: 'failed'; message: string }

export type IdentificationResult = {
  visual: VisualExtraction | null
  visualError: string | null
  inventoryMatches: InventoryMatch[]
  candidates: CatalogCandidate[]
  supplierLinks: SupplierLink[]
  supplierShortcuts: SupplierLink[]
  providerStatus: 'skipped' | 'ok' | 'unconfigured' | 'failed'
  providerMessage: string | null
}

export const PARTS_SEARCH_CONFIGURATION_MESSAGE =
  'External parts search is not configured. Set GEMINI_API_KEY on the server. That same key reads part photos. You can still type the part details and save a photo.'

export const GEMINI_VISION_CONFIGURATION_MESSAGE =
  'Photo reading is not configured. Set GEMINI_API_KEY on the server. You can still type the number on the part and save the photo with the part.'
