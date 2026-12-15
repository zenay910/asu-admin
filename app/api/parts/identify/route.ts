import { NextRequest, NextResponse } from 'next/server'
import { findPartsByVerifiedIdentifiers } from '@/lib/data/parts'
import { extractPartMarkings } from '@/lib/parts/identify/extract-markings'
import { identifyPart } from '@/lib/parts/identify/identify'
import { readCatalogPage } from '@/lib/parts/identify/fetch-page'
import { searchPartsCatalog } from '@/lib/parts/identify/gemini-search'
import { linkFromPastedUrl } from '@/lib/parts/identify/supplier-page'
import type { VisualExtraction } from '@/lib/parts/identify/types'
import { preserveMarking } from '@/lib/parts/identify/text'
import { createClient } from '@/lib/supabase/server'

export const maxDuration = 60

async function requireAuth(): Promise<boolean> {
  const supabase = await createClient()
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()
  return !error && !!user
}

export async function POST(request: NextRequest) {
  if (!(await requireAuth())) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized' },
      { status: 401 },
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON body' },
      { status: 400 },
    )
  }

  const raw = body != null && typeof body === 'object' ? (body as Record<string, unknown>) : null
  if (!raw) {
    return NextResponse.json(
      { success: false, error: 'Invalid request body.' },
      { status: 400 },
    )
  }

  const observedMarking =
    typeof raw.observedMarking === 'string' ? preserveMarking(raw.observedMarking) : ''
  const sourceModelNumber =
    typeof raw.sourceModelNumber === 'string' ? preserveMarking(raw.sourceModelNumber) : ''
  const applianceBrand = typeof raw.applianceBrand === 'string' ? raw.applianceBrand : ''
  if (typeof raw.pastedUrl === 'string' && raw.pastedUrl.trim()) {
    const pasted = await linkFromPastedUrl(raw.pastedUrl, {
      observedIdentifier: observedMarking || null,
      applianceModel: sourceModelNumber || null,
    })
    if (!pasted.ok) {
      return NextResponse.json({ success: false, error: pasted.error }, { status: 400 })
    }
    return NextResponse.json({ success: true, link: pasted.link })
  }
  const image = typeof raw.image === 'string' ? raw.image : ''
  const mimeType = typeof raw.mimeType === 'string' ? raw.mimeType : 'image/jpeg'

  if (!image && !observedMarking && !sourceModelNumber) {
    return NextResponse.json(
      { success: false, error: 'Add a photo, a number from the part, or an appliance model.' },
      { status: 400 },
    )
  }
  if (image.length > 8_000_000) {
    return NextResponse.json(
      { success: false, error: 'That photo is too large. Try another picture.' },
      { status: 400 },
    )
  }

  let visual: VisualExtraction | null = null
  let visualError: string | null = null
  if (image) {
    const extracted = await extractPartMarkings(image, mimeType)
    if (extracted.ok) visual = extracted.visual
    else visualError = extracted.error
  }

  try {
    const result = await identifyPart(
      { observedMarking, sourceModelNumber, applianceBrand, visual, visualError },
      {
        findInventory: async (identifiers) => {
          const matches = await findPartsByVerifiedIdentifiers(identifiers)
          return matches.map((match) => ({
            id: match.part.id,
            partNumber: match.part.part_number,
            name: match.part.name,
            quantityOnHand: match.part.quantity_on_hand,
            matchedOn: match.matchedOn,
            matchedIdentifier: match.matchedIdentifier,
          }))
        },
        searchCatalog: (query) => searchPartsCatalog(query, { brand: applianceBrand }),
        readPage: (hit) => readCatalogPage(hit.url),
      },
    )
    return NextResponse.json({ success: true, result })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Lookup failed'
    return NextResponse.json({ success: false, error: message }, { status: 500 })
  }
}
