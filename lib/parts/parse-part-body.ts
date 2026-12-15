import type { CreatePartInput, UpdatePartInput } from '@/lib/data/parts'
import { parseSupplierLinks } from '@/lib/parts/identify/supplier-page'
import type { PartIdentification, PartStatus } from '@/lib/types/inventory'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function friendlyPartDbError(message: string): string {
  if (
    message.includes('duplicate key') ||
    message.includes('parts_part_number_key') ||
    message.includes('unique constraint')
  ) {
    return 'A part with this part number already exists.'
  }
  return message
}

function parseOptionalNumber(
  raw: unknown,
  field: string,
  options: { allowNull?: boolean; min?: number } = {},
): { ok: true; value: number | null | undefined } | { ok: false; error: string } {
  if (raw === undefined) {
    return { ok: true, value: undefined }
  }
  if (raw === null || raw === '') {
    if (options.allowNull) return { ok: true, value: null }
    return { ok: true, value: undefined }
  }
  const num = Number(raw)
  if (!Number.isFinite(num)) {
    return { ok: false, error: `${field} must be a number` }
  }
  if (options.min != null && num < options.min) {
    return { ok: false, error: `${field} must be at least ${options.min}` }
  }
  return { ok: true, value: num }
}

function preservedText(
  raw: unknown,
  field: string,
): { ok: true; value: string | null | undefined } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, value: undefined }
  if (raw === null) return { ok: true, value: null }
  if (typeof raw !== 'string') {
    return { ok: false, error: `${field} must be text so leading zeros are preserved` }
  }
  const trimmed = raw.trim()
  return { ok: true, value: trimmed ? trimmed : null }
}

function parseIdentification(raw: unknown): PartIdentification | null | undefined {
  if (raw === undefined) return undefined
  if (raw === null) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) return null
  const row = raw as Record<string, unknown>
  const visualRaw = row.visual
  let visual: PartIdentification['visual'] = null
  if (visualRaw != null && typeof visualRaw === 'object' && !Array.isArray(visualRaw)) {
    const visualRow = visualRaw as Record<string, unknown>
    const markings = Array.isArray(visualRow.markings)
      ? visualRow.markings.slice(0, 12).flatMap((entry) => {
          if (entry == null || typeof entry !== 'object') return []
          const marking = entry as Record<string, unknown>
          const text = typeof marking.text === 'string' ? marking.text.trim().slice(0, 80) : ''
          if (!text) return []
          return [
            {
              text,
              kind: typeof marking.kind === 'string' ? marking.kind.slice(0, 40) : 'other',
              uncertain: marking.uncertain === true || text.includes('?'),
              uncertaintyNote:
                typeof marking.uncertaintyNote === 'string'
                  ? marking.uncertaintyNote.slice(0, 240)
                  : null,
            },
          ]
        })
      : []
    visual = {
      markings,
      componentType:
        typeof visualRow.componentType === 'string'
          ? visualRow.componentType.trim().slice(0, 80) || null
          : null,
      componentTypeNote:
        typeof visualRow.componentTypeNote === 'string'
          ? visualRow.componentTypeNote.slice(0, 240) || null
          : null,
    }
  }

  const evidenceRaw = row.fieldEvidence
  const fieldEvidence: PartIdentification['fieldEvidence'] = {}
  if (evidenceRaw != null && typeof evidenceRaw === 'object' && !Array.isArray(evidenceRaw)) {
    for (const [key, value] of Object.entries(evidenceRaw)) {
      if (value === 'visual' || value === 'catalog' || value === 'manual') {
        fieldEvidence[key.slice(0, 40)] = value
      }
    }
  }

  const compatibleModels = Array.isArray(row.compatibleModels)
    ? row.compatibleModels
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter(Boolean)
        .slice(0, 12)
    : []

  return {
    visual,
    acceptedSourceUrl:
      typeof row.acceptedSourceUrl === 'string'
        ? row.acceptedSourceUrl.trim().slice(0, 500) || null
        : null,
    fieldEvidence,
    compatibleModels,
  }
}

export function parseCreatePartBody(
  body: unknown,
): { ok: true; input: CreatePartInput } | { ok: false; error: string } {
  if (body == null || typeof body !== 'object') {
    return { ok: false, error: 'Invalid request body.' }
  }

  const raw = body as Record<string, unknown>
  const partNumber = preservedText(raw.part_number, 'part_number')
  if (!partNumber.ok) return partNumber
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''

  if (!name) {
    return { ok: false, error: 'Missing required field: name' }
  }

  const input: CreatePartInput = { name }
  if (partNumber.value !== undefined) input.part_number = partNumber.value

  const observed = preservedText(raw.observed_marking, 'observed_marking')
  if (!observed.ok) return observed
  if (observed.value !== undefined) input.observed_marking = observed.value

  const replacement = preservedText(raw.replacement_part_number, 'replacement_part_number')
  if (!replacement.ok) return replacement
  if (replacement.value !== undefined) input.replacement_part_number = replacement.value

  const sourceModel = preservedText(raw.source_model_number, 'source_model_number')
  if (!sourceModel.ok) return sourceModel
  if (sourceModel.value !== undefined) input.source_model_number = sourceModel.value

  if (raw.source_appliance_id !== undefined) {
    if (raw.source_appliance_id == null || raw.source_appliance_id === '') {
      input.source_appliance_id = null
    } else if (
      typeof raw.source_appliance_id === 'string' &&
      UUID_PATTERN.test(raw.source_appliance_id)
    ) {
      input.source_appliance_id = raw.source_appliance_id
    } else {
      return { ok: false, error: 'source_appliance_id must be a valid appliance id' }
    }
  }

  if (raw.identification !== undefined) {
    input.identification = parseIdentification(raw.identification) ?? null
  }
  if (raw.supplier_links !== undefined) {
    input.supplier_links = parseSupplierLinks(raw.supplier_links)
  }

  if (raw.description !== undefined) {
    input.description =
      raw.description == null ? null : String(raw.description).trim() || null
  }
  if (raw.brand !== undefined) {
    input.brand = raw.brand == null ? null : String(raw.brand).trim() || null
  }
  if (raw.category !== undefined) {
    input.category =
      raw.category == null ? null : String(raw.category).trim() || null
  }
  if (raw.location !== undefined) {
    input.location =
      raw.location == null ? null : String(raw.location).trim() || null
  }

  const qty = parseOptionalNumber(raw.quantity_on_hand, 'quantity_on_hand', {
    min: 0,
  })
  if (!qty.ok) return { ok: false, error: qty.error }
  if (qty.value !== undefined) input.quantity_on_hand = qty.value as number

  const threshold = parseOptionalNumber(raw.reorder_threshold, 'reorder_threshold', {
    allowNull: true,
    min: 0,
  })
  if (!threshold.ok) return { ok: false, error: threshold.error }
  if (threshold.value !== undefined) {
    input.reorder_threshold = threshold.value
  }

  const unitCost = parseOptionalNumber(raw.unit_cost, 'unit_cost', {
    allowNull: true,
    min: 0,
  })
  if (!unitCost.ok) return { ok: false, error: unitCost.error }
  if (unitCost.value !== undefined) input.unit_cost = unitCost.value

  const unitPrice = parseOptionalNumber(raw.unit_price, 'unit_price', {
    allowNull: true,
    min: 0,
  })
  if (!unitPrice.ok) return { ok: false, error: unitPrice.error }
  if (unitPrice.value !== undefined) input.unit_price = unitPrice.value

  if (raw.status !== undefined) {
    const status = String(raw.status)
    if (status !== 'Active' && status !== 'Discontinued') {
      return { ok: false, error: 'Invalid status; use Active or Discontinued' }
    }
    input.status = status as PartStatus
  }

  return { ok: true, input }
}

export function parseUpdatePartBody(
  body: unknown,
): { ok: true; input: UpdatePartInput } | { ok: false; error: string } {
  const parsed = parseCreatePartBody(body)
  if (!parsed.ok) return parsed
  return { ok: true, input: parsed.input }
}
