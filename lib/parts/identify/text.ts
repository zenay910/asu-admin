import type { ExtractedMarking, MarkingKind, VisualExtraction } from './types'

const MARKING_KINDS: MarkingKind[] = [
  'possible_identifier',
  'logo',
  'casting',
  'housing',
  'supplier_code',
  'other',
]

export function isPublicHttpUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::1'
  ) {
    return false
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!ipv4) return true
  const a = Number(ipv4[1])
  const b = Number(ipv4[2])
  if (a === 10 || a === 127 || a === 0) return false
  if (a === 169 && b === 254) return false
  if (a === 192 && b === 168) return false
  if (a === 172 && b >= 16 && b <= 31) return false
  return true
}

/** Trim surrounding whitespace only. Leading zeros and suffixes stay as written. */
export function preserveMarking(value: string | null | undefined): string {
  if (value == null) return ''
  return value.trim()
}

export function sameIdentifier(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase()
}

export function findExactToken(text: string, token: string): string | null {
  const preserved = preserveMarking(token)
  if (!preserved) return null
  const escaped = preserved.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(
    `(^|[^A-Za-z0-9])(${escaped})(?![A-Za-z0-9])`,
    'i',
  ).exec(text)
  return match?.[2] ?? null
}

export function descriptiveComponentName(componentType: string): string {
  const trimmed = componentType.trim().replace(/\s+/g, ' ')
  if (!trimmed) return ''
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

export function inventoryIdentifiers(
  typedMarking: string,
  markings: ExtractedMarking[],
): string[] {
  const keys: string[] = []
  const add = (value: string) => {
    const preserved = preserveMarking(value)
    if (!preserved) return
    if (keys.some((key) => sameIdentifier(key, preserved))) return
    keys.push(preserved)
  }

  add(typedMarking)
  for (const marking of markings) {
    if (marking.kind !== 'possible_identifier') continue
    if (marking.uncertain || marking.text.includes('?')) continue
    add(marking.text)
  }
  return keys
}

export function clueCode(markings: ExtractedMarking[]): string | null {
  for (const marking of markings) {
    if (marking.kind === 'possible_identifier') continue
    if (marking.uncertain || marking.text.includes('?')) continue
    const text = preserveMarking(marking.text)
    if (text && /\d/.test(text)) return text
  }
  return null
}

export function sanitizeVisualExtraction(raw: unknown): VisualExtraction | null {
  if (raw == null || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const markings: ExtractedMarking[] = []
  const rawMarkings = Array.isArray(record.markings) ? record.markings : []

  for (const entry of rawMarkings) {
    if (markings.length >= 12) break
    if (entry == null || typeof entry !== 'object') continue
    const row = entry as Record<string, unknown>
    const text = preserveMarking(typeof row.text === 'string' ? row.text : '')
    if (!text || text.length > 80) continue
    const kind = MARKING_KINDS.includes(row.kind as MarkingKind)
      ? (row.kind as MarkingKind)
      : 'other'
    const uncertain = row.uncertain === true || text.includes('?')
    const note =
      typeof row.uncertainty_note === 'string'
        ? row.uncertainty_note.trim().slice(0, 240)
        : typeof row.uncertaintyNote === 'string'
          ? row.uncertaintyNote.trim().slice(0, 240)
          : ''
    markings.push({
      text,
      kind,
      uncertain,
      uncertaintyNote: uncertain ? note || 'Some characters are unclear.' : null,
    })
  }

  const componentRaw =
    typeof record.component_type === 'string'
      ? record.component_type
      : typeof record.componentType === 'string'
        ? record.componentType
        : ''
  const component = componentRaw.trim().replace(/\s+/g, ' ').slice(0, 80)
  const componentLooksLikeNumber =
    component.length > 0 &&
    !/\s/.test(component) &&
    /\d/.test(component) &&
    component.length >= 5
  const noteRaw =
    typeof record.component_type_note === 'string'
      ? record.component_type_note
      : typeof record.componentTypeNote === 'string'
        ? record.componentTypeNote
        : ''

  return {
    markings,
    componentType: component && !componentLooksLikeNumber ? component : null,
    componentTypeNote: noteRaw.trim().slice(0, 240) || null,
  }
}
