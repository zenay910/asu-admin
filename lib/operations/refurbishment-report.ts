import type {
  MachineType,
  RefurbishmentStatus,
  RefurbishmentTestOutcome,
} from '@/lib/types/refurbishment'

export type { RefurbishmentTestOutcome } from '@/lib/types/refurbishment'

export type RefurbishmentCleaningStatus = 'cleaned' | 'pending' | 'not_needed'

/** Eight report columns on public.refurbishments used by save/complete. */
export type RefurbishmentReportFields = {
  initial_symptoms: string | null
  error_codes: string | null
  work_needed: string | null
  work_performed: string | null
  cleaning_status: string | null
  test_mode_used: string | null
  test_outcome: RefurbishmentTestOutcome | null
  final_results: string | null
  symptom_option_ids?: string[] | null
  symptom_notes?: string | null
  repair_option_ids?: string[] | null
  repair_notes?: string | null
  test_method_option_ids?: string[] | null
  test_method_notes?: string | null
}

/** Stable catalog ids. Labels stay display-only and are mirrored into legacy text columns. */
export const REFURBISHMENT_OPTION_CATALOG = [
  { id: 'symptom.washer.not_draining', kind: 'symptom', machineType: 'Washer', label: 'Not draining' },
  { id: 'symptom.washer.not_spinning', kind: 'symptom', machineType: 'Washer', label: 'Not spinning' },
  { id: 'symptom.washer.leaking', kind: 'symptom', machineType: 'Washer', label: 'Leaking' },
  { id: 'symptom.dryer.no_heat', kind: 'symptom', machineType: 'Dryer', label: 'No heat' },
  { id: 'symptom.dryer.drum_not_turning', kind: 'symptom', machineType: 'Dryer', label: 'Drum not turning' },
  { id: 'symptom.dryer.long_dry_time', kind: 'symptom', machineType: 'Dryer', label: 'Long dry time' },
  { id: 'symptom.shared.no_power', kind: 'symptom', machineType: null, label: 'No power' },
  { id: 'symptom.shared.noise', kind: 'symptom', machineType: null, label: 'Noise' },
  { id: 'symptom.shared.no_fault_found', kind: 'symptom', machineType: null, label: 'No fault found' },
  { id: 'repair.cleared_obstruction', kind: 'repair', machineType: null, label: 'Cleared obstruction' },
  { id: 'repair.replaced_part', kind: 'repair', machineType: null, label: 'Replaced part' },
  { id: 'repair.adjusted_component', kind: 'repair', machineType: null, label: 'Adjusted component' },
  { id: 'repair.cleaned', kind: 'repair', machineType: null, label: 'Cleaned' },
  { id: 'repair.no_repair_needed', kind: 'repair', machineType: null, label: 'No repair needed' },
  { id: 'test.shared.diagnostic_mode', kind: 'test_method', machineType: null, label: 'Diagnostic mode' },
  { id: 'test.shared.full_cycle', kind: 'test_method', machineType: null, label: 'Full cycle' },
  { id: 'test.washer.drain_spin', kind: 'test_method', machineType: 'Washer', label: 'Drain/spin' },
  { id: 'test.dryer.heat_cycle', kind: 'test_method', machineType: 'Dryer', label: 'Heat cycle' },
] as const

type CatalogOption = {
  id: string
  kind: 'symptom' | 'repair' | 'test_method'
  machineType: 'Washer' | 'Dryer' | null
  label: string
}

const CATALOG_OPTIONS: readonly CatalogOption[] = REFURBISHMENT_OPTION_CATALOG

const OPTION_BY_LABEL = new Map<string, string>(
  CATALOG_OPTIONS.map((option) => [option.label, option.id]),
)
const OPTION_BY_ID = new Map<string, CatalogOption>(
  CATALOG_OPTIONS.map((option) => [option.id, option]),
)

export function catalogIdsForLabels(labels: readonly string[]): string[] {
  return labels.flatMap((label) => {
    const id = OPTION_BY_LABEL.get(label)
    return id ? [id] : []
  })
}

export function catalogLabelsForIds(ids: readonly string[] | null | undefined): string[] {
  if (!ids) return []
  return ids.flatMap((id) => {
    const label = OPTION_BY_ID.get(id)?.label
    return label ? [label] : []
  })
}

export const REFURBISHMENT_CLEANING_STATUSES = [
  'cleaned',
  'pending',
  'not_needed',
] as const satisfies readonly RefurbishmentCleaningStatus[]

export const REFURBISHMENT_TEST_OUTCOMES = [
  'passed',
  'failed',
  'not_tested',
] as const satisfies readonly RefurbishmentTestOutcome[]

export const CLEANING_STATUS_LABELS: Record<RefurbishmentCleaningStatus, string> =
  {
    cleaned: 'Cleaned',
    pending: 'Pending',
    not_needed: 'Not needed',
  }

const SHARED_SYMPTOM_PRESETS = [
  'No power',
  'Noise',
  'No fault found',
] as const

const WASHER_SYMPTOM_PRESETS = [
  'Not draining',
  'Not spinning',
  'Leaking',
] as const

const DRYER_SYMPTOM_PRESETS = [
  'No heat',
  'Drum not turning',
  'Long dry time',
] as const

export const REPAIR_WORK_PRESETS = [
  'Cleared obstruction',
  'Replaced part',
  'Adjusted component',
  'Cleaned',
  'No repair needed',
] as const

const SHARED_TEST_METHOD_PRESETS = ['Diagnostic mode', 'Full cycle'] as const

const WASHER_TEST_METHOD_PRESETS = ['Drain/spin'] as const

const DRYER_TEST_METHOD_PRESETS = ['Heat cycle'] as const

export const LEGACY_CLEANING_NOTE_PREFIX = 'Previous cleaning note: '

const STAGING_LABEL = 'Staging'
const COMPLETED_LABEL = 'Completed'
const IN_PROGRESS_LABEL = 'In progress'
const NEEDS_ATTENTION_LABEL = 'Needs attention'

export function symptomPresetsFor(
  machineType: MachineType | '' | null | undefined,
): readonly string[] {
  if (machineType === 'Washer') {
    return [...WASHER_SYMPTOM_PRESETS, ...SHARED_SYMPTOM_PRESETS]
  }
  if (machineType === 'Dryer') {
    return [...DRYER_SYMPTOM_PRESETS, ...SHARED_SYMPTOM_PRESETS]
  }
  return [...WASHER_SYMPTOM_PRESETS, ...DRYER_SYMPTOM_PRESETS, ...SHARED_SYMPTOM_PRESETS]
}

export function testMethodPresetsFor(
  machineType: MachineType | '' | null | undefined,
): readonly string[] {
  if (machineType === 'Washer') {
    return [...SHARED_TEST_METHOD_PRESETS, ...WASHER_TEST_METHOD_PRESETS]
  }
  if (machineType === 'Dryer') {
    return [...SHARED_TEST_METHOD_PRESETS, ...DRYER_TEST_METHOD_PRESETS]
  }
  return [
    ...SHARED_TEST_METHOD_PRESETS,
    ...WASHER_TEST_METHOD_PRESETS,
    ...DRYER_TEST_METHOD_PRESETS,
  ]
}

export function isCanonicalCleaningStatus(
  value: string | null | undefined,
): value is RefurbishmentCleaningStatus {
  return (
    value === 'cleaned' || value === 'pending' || value === 'not_needed'
  )
}

export function isRefurbishmentTestOutcome(
  value: string | null | undefined,
): value is RefurbishmentTestOutcome {
  return (
    value === 'passed' || value === 'failed' || value === 'not_tested'
  )
}

export type ParsedSelectableField = {
  selectedPresets: string[]
  customLines: string[]
}

function splitStoredLines(stored: string | null | undefined): string[] {
  if (stored == null) return []
  if (stored === '') return []
  return stored.split('\n')
}

/** Parse newline-separated preset/custom lines; legacy single-line blobs stay custom. */
export function parseSelectableField(
  stored: string | null | undefined,
  presetOrder: readonly string[],
): ParsedSelectableField {
  const allowed = new Set(presetOrder)
  const selectedPresets: string[] = []
  const customLines: string[] = []
  const seenPresets = new Set<string>()

  for (const rawLine of splitStoredLines(stored)) {
    const line = rawLine.trimEnd()
    if (!line.trim()) continue
    if (allowed.has(line) && !seenPresets.has(line)) {
      seenPresets.add(line)
      selectedPresets.push(line)
      continue
    }
    customLines.push(line)
  }

  return {
    selectedPresets: orderPresets(selectedPresets, presetOrder),
    customLines,
  }
}

function orderPresets(selected: string[], presetOrder: readonly string[]): string[] {
  const selectedSet = new Set(selected)
  return presetOrder.filter((preset) => selectedSet.has(preset))
}

/** Serialize selected presets (fixed order) plus custom lines; empty becomes null. */
export function serializeSelectableField(
  selectedPresets: readonly string[],
  customLines: readonly string[],
  presetOrder: readonly string[],
): string | null {
  const lines = [
    ...orderPresets([...selectedPresets], presetOrder),
    ...customLines.map((line) => line.trimEnd()).filter((line) => line.length > 0),
  ]
  if (lines.length === 0) return null
  return lines.join('\n')
}

export function toggleSymptomPreset(
  selectedPresets: readonly string[],
  preset: string,
  machineType: MachineType,
): string[] {
  const allowed = new Set<string>(symptomPresetsFor(machineType))
  if (!allowed.has(preset)) return [...selectedPresets]

  const selected = new Set(selectedPresets)
  if (preset === 'No fault found') {
    if (selected.has(preset)) {
      selected.delete(preset)
      return [...selected]
    }
    return ['No fault found']
  }

  selected.delete('No fault found')
  if (selected.has(preset)) {
    selected.delete(preset)
  } else {
    selected.add(preset)
  }
  return orderPresets([...selected], symptomPresetsFor(machineType))
}

export function toggleRepairWorkPreset(
  selectedPresets: readonly string[],
  preset: string,
): string[] {
  const allowed = new Set<string>(REPAIR_WORK_PRESETS)
  if (!allowed.has(preset)) return [...selectedPresets]

  const selected = new Set(selectedPresets)
  if (preset === 'No repair needed') {
    if (selected.has(preset)) {
      selected.delete(preset)
      return [...selected]
    }
    return ['No repair needed']
  }

  selected.delete('No repair needed')
  if (selected.has(preset)) {
    selected.delete(preset)
  } else {
    selected.add(preset)
  }
  return orderPresets([...selected], REPAIR_WORK_PRESETS)
}

export function toggleTestMethodPreset(
  selectedPresets: readonly string[],
  preset: string,
  machineType: MachineType,
): string[] {
  const allowed = new Set<string>(testMethodPresetsFor(machineType))
  if (!allowed.has(preset)) return [...selectedPresets]

  const selected = new Set(selectedPresets)
  if (selected.has(preset)) {
    selected.delete(preset)
  } else {
    selected.add(preset)
  }
  return orderPresets([...selected], testMethodPresetsFor(machineType))
}

/** When picking a canonical cleaning value, preserve a legacy free-text note once in work_performed. */
export function adoptLegacyCleaningNote(
  workPerformed: string | null | undefined,
  legacyCleaningStatus: string | null | undefined,
  nextCleaningStatus: RefurbishmentCleaningStatus,
): string | null {
  void nextCleaningStatus

  if (
    legacyCleaningStatus == null ||
    isCanonicalCleaningStatus(legacyCleaningStatus)
  ) {
    return workPerformed?.trim() ? workPerformed : null
  }

  const adoptionLine = `${LEGACY_CLEANING_NOTE_PREFIX}${legacyCleaningStatus}`
  if (workPerformed?.includes(adoptionLine)) {
    return workPerformed.trim() ? workPerformed : null
  }

  const parsed = parseSelectableField(workPerformed, REPAIR_WORK_PRESETS)
  return serializeSelectableField(
    parsed.selectedPresets,
    [...parsed.customLines, adoptionLine],
    REPAIR_WORK_PRESETS,
  )
}

function testMethodLinesInvalid(testModeUsed: string | null | undefined): boolean {
  const trimmed = (testModeUsed ?? '').trim()
  if (!trimmed) return true

  const lines = splitStoredLines(testModeUsed).map((line) => line.trim())
  const nonEmpty = lines.filter((line) => line.length > 0)
  if (nonEmpty.length === 0) return true

  return nonEmpty.some((line) => line.toLowerCase() === 'not tested')
}

export function validateRefurbishmentCompletion(
  fields: Pick<
    RefurbishmentReportFields,
    'test_mode_used' | 'test_outcome' | 'cleaning_status'
  >,
): { ok: true } | { ok: false; reasons: string[] } {
  const reasons: string[] = []

  if (testMethodLinesInvalid(fields.test_mode_used)) {
    reasons.push('Choose a test method.')
  }

  if (fields.test_outcome !== 'passed') {
    reasons.push('Test result must be Passed.')
  }

  if (
    fields.cleaning_status !== 'cleaned' &&
    fields.cleaning_status !== 'not_needed'
  ) {
    reasons.push('Mark cleaning as Cleaned or Not needed.')
  }

  if (reasons.length > 0) {
    return { ok: false, reasons }
  }
  return { ok: true }
}

export function bayCardLabel(
  status: RefurbishmentStatus,
  testOutcome: string | null | undefined,
): string {
  if (status === 'completed') return COMPLETED_LABEL
  if (status === 'staging') return STAGING_LABEL
  if (testOutcome === 'failed') return NEEDS_ATTENTION_LABEL
  if (status === 'diagnostic' || status === 'repair' || status === 'testing') {
    return IN_PROGRESS_LABEL
  }
  return status
}