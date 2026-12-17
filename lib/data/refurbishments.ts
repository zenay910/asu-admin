import { createClient } from '@/lib/supabase/server'
import { createAppliance } from '@/lib/data/appliances'
import { getBayById, listBays } from '@/lib/data/bays'
import type {
  MachineType,
  Refurbishment,
  RefurbishmentPart,
  RefurbishmentStatus,
  RefurbishmentTestOutcome,
} from '@/lib/types/refurbishment'

export type RefurbishmentReportFieldsInput = {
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

const ACTIVE_REPORT_STATUSES: RefurbishmentStatus[] = [
  'diagnostic',
  'repair',
  'testing',
]

export type CreateRefurbishmentInput = {
  appliance_id: string
  bay_id?: string | null
  status?: RefurbishmentStatus
  source?: string | null
  cost?: number | null
  initial_symptoms?: string | null
  error_codes?: string | null
  work_needed?: string | null
  work_performed?: string | null
  cleaning_status?: string | null
  test_mode_used?: string | null
  test_outcome?: Refurbishment['test_outcome']
  final_results?: string | null
}

export type UpdateRefurbishmentFieldsInput = Partial<
  Omit<CreateRefurbishmentInput, 'appliance_id'>
>

export type RefurbishmentApplianceSummary = {
  refurbishment: Refurbishment
  appliance: {
    id: string
    title: string
    brand: string
    model_number: string
    type: string | null
  }
}

export type RefurbishmentPartLine = RefurbishmentPart & {
  part_number: string
  part_name: string
}

function mapRefurbishment(row: Record<string, unknown>): Refurbishment {
  return {
    id: String(row.id),
    created_at: String(row.created_at),
    updated_at: row.updated_at != null ? String(row.updated_at) : null,
    appliance_id: String(row.appliance_id),
    bay_id: row.bay_id != null ? String(row.bay_id) : null,
    status: row.status as RefurbishmentStatus,
    source: row.source != null ? String(row.source) : null,
    cost: row.cost != null ? Number(row.cost) : null,
    initial_symptoms:
      row.initial_symptoms != null ? String(row.initial_symptoms) : null,
    error_codes: row.error_codes != null ? String(row.error_codes) : null,
    work_needed: row.work_needed != null ? String(row.work_needed) : null,
    work_performed:
      row.work_performed != null ? String(row.work_performed) : null,
    cleaning_status:
      row.cleaning_status != null ? String(row.cleaning_status) : null,
    test_mode_used:
      row.test_mode_used != null ? String(row.test_mode_used) : null,
    test_outcome:
      row.test_outcome != null
        ? (String(row.test_outcome) as Refurbishment['test_outcome'])
        : null,
    final_results: row.final_results != null ? String(row.final_results) : null,
    symptom_option_ids: mapTextArray(row.symptom_option_ids),
    symptom_notes: row.symptom_notes != null ? String(row.symptom_notes) : null,
    repair_option_ids: mapTextArray(row.repair_option_ids),
    repair_notes: row.repair_notes != null ? String(row.repair_notes) : null,
    test_method_option_ids: mapTextArray(row.test_method_option_ids),
    test_method_notes:
      row.test_method_notes != null ? String(row.test_method_notes) : null,
  }
}

function mapTextArray(value: unknown): string[] | null {
  if (value == null) return null
  if (!Array.isArray(value)) return null
  return value.map((item) => String(item))
}

function throwOnError(error: { message: string } | null, context: string): void {
  if (error) {
    throw new Error(`${context}: ${error.message}`)
  }
}

function nestedApplianceRow(
  row: Record<string, unknown>,
): Record<string, unknown> | null {
  const nested = row.appliances
  if (nested == null) return null
  if (Array.isArray(nested)) {
    const first = nested[0]
    return first != null ? (first as Record<string, unknown>) : null
  }
  return nested as Record<string, unknown>
}

function mapRefurbishmentApplianceSummary(
  row: Record<string, unknown>,
): RefurbishmentApplianceSummary | null {
  const applianceRow = nestedApplianceRow(row)
  if (!applianceRow) return null

  const refurbishment = mapRefurbishment(
    Object.fromEntries(
      Object.entries(row).filter(([key]) => key !== 'appliances'),
    ) as Record<string, unknown>,
  )

  return {
    refurbishment,
    appliance: {
      id: String(applianceRow.id),
      title: String(applianceRow.title),
      brand: String(applianceRow.brand),
      model_number: String(applianceRow.model_number),
      type: applianceRow.type != null ? String(applianceRow.type) : null,
    },
  }
}

export async function listStagingRefurbishmentsWithAppliances(): Promise<
  RefurbishmentApplianceSummary[]
> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('refurbishments')
    .select(
      `
      *,
      appliances (
        id,
        title,
        brand,
        model_number,
        type
      )
    `,
    )
    .eq('status', 'staging')
    .is('bay_id', null)
    .order('created_at', { ascending: false })

  throwOnError(error, 'Failed to list staging refurbishments')
  return (data ?? [])
    .map((row) =>
      mapRefurbishmentApplianceSummary(row as Record<string, unknown>),
    )
    .filter((row): row is RefurbishmentApplianceSummary => row != null)
}

export async function listStagingRefurbishmentsByMachineType(
  machineType: MachineType,
): Promise<RefurbishmentApplianceSummary[]> {
  const staging = await listStagingRefurbishmentsWithAppliances()
  return staging.filter(
    (row) => row.appliance.type === machineType,
  )
}

export async function listActiveBayAssignmentsWithAppliances(): Promise<
  RefurbishmentApplianceSummary[]
> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('refurbishments')
    .select(
      `
      *,
      appliances (
        id,
        title,
        brand,
        model_number,
        type
      )
    `,
    )
    .not('bay_id', 'is', null)
    .neq('status', 'completed')
    .order('created_at', { ascending: false })

  throwOnError(error, 'Failed to list active bay assignments')
  return (data ?? [])
    .map((row) =>
      mapRefurbishmentApplianceSummary(row as Record<string, unknown>),
    )
    .filter((row): row is RefurbishmentApplianceSummary => row != null)
}

function mapRefurbishmentPart(row: Record<string, unknown>): RefurbishmentPart {
  return {
    id: String(row.id),
    created_at: String(row.created_at),
    refurbishment_id: String(row.refurbishment_id),
    part_id: String(row.part_id),
    quantity: Number(row.quantity),
    unit_price: Number(row.unit_price),
  }
}

function nestedPartCatalogRow(
  row: Record<string, unknown>,
): Record<string, unknown> | null {
  const nested = row.parts
  if (nested == null) return null
  if (Array.isArray(nested)) {
    const first = nested[0]
    return first != null ? (first as Record<string, unknown>) : null
  }
  return nested as Record<string, unknown>
}

function mapRefurbishmentPartLine(
  row: Record<string, unknown>,
): RefurbishmentPartLine | null {
  const part = mapRefurbishmentPart(row)
  const partRow = nestedPartCatalogRow(row)
  if (!partRow) return null
  return {
    ...part,
    part_number: partRow.part_number != null ? String(partRow.part_number) : '',
    part_name: String(partRow.name),
  }
}

export async function listRefurbishmentParts(
  refurbishmentId: string,
): Promise<RefurbishmentPartLine[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('refurbishment_parts')
    .select(
      `
      id,
      created_at,
      refurbishment_id,
      part_id,
      quantity,
      unit_price,
      parts (
        part_number,
        name
      )
    `,
    )
    .eq('refurbishment_id', refurbishmentId)
    .order('created_at', { ascending: true })

  throwOnError(error, 'Failed to list refurbishment parts')
  return (data ?? [])
    .map((row) => mapRefurbishmentPartLine(row as Record<string, unknown>))
    .filter((row): row is RefurbishmentPartLine => row != null)
}

function legacyRefurbishmentInsertPayload(
  input: CreateRefurbishmentInput,
): Record<string, unknown> {
  return {
    appliance_id: input.appliance_id,
    bay_id: input.bay_id ?? null,
    status: input.status ?? 'staging',
    source: input.source ?? null,
    cost: input.cost ?? null,
    initial_symptoms: input.initial_symptoms ?? null,
    error_codes: input.error_codes ?? null,
    work_needed: input.work_needed ?? null,
    cleaning_status: input.cleaning_status ?? null,
    test_mode_used: input.test_mode_used ?? null,
    final_results: input.final_results ?? null,
  }
}

function isR2RefurbishmentColumnError(
  error: { code?: string; message?: string } | null,
): boolean {
  if (error?.code !== 'PGRST204') return false
  const message = error.message ?? ''
  return message.includes('work_performed') || message.includes('test_outcome')
}

export async function createRefurbishment(
  input: CreateRefurbishmentInput,
): Promise<Refurbishment> {
  const supabase = await createClient()
  const legacyPayload = legacyRefurbishmentInsertPayload(input)
  const wantsR2Columns =
    input.work_performed != null || input.test_outcome != null
  const payload: Record<string, unknown> = wantsR2Columns
    ? {
        ...legacyPayload,
        work_performed: input.work_performed ?? null,
        test_outcome: input.test_outcome ?? null,
      }
    : legacyPayload

  let { data, error } = await supabase
    .from('refurbishments')
    .insert(payload)
    .select('*')
    .single()

  if (error && isR2RefurbishmentColumnError(error)) {
    const retry = await supabase
      .from('refurbishments')
      .insert(legacyPayload)
      .select('*')
      .single()
    data = retry.data
    error = retry.error
  }

  throwOnError(error, 'Failed to create refurbishment')
  return mapRefurbishment(data as Record<string, unknown>)
}

export async function getRefurbishmentById(
  id: string,
): Promise<Refurbishment | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('refurbishments')
    .select('*')
    .eq('id', id)
    .maybeSingle()

  throwOnError(error, 'Failed to fetch refurbishment')
  if (!data) return null
  return mapRefurbishment(data as Record<string, unknown>)
}

export async function getRefurbishmentByAppliance(
  applianceId: string,
): Promise<Refurbishment | null> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('refurbishments')
    .select('*')
    .eq('appliance_id', applianceId)
    .maybeSingle()

  throwOnError(error, 'Failed to fetch refurbishment by appliance')
  if (!data) return null
  return mapRefurbishment(data as Record<string, unknown>)
}

export async function listRefurbishmentsByStatus(
  status: RefurbishmentStatus,
): Promise<Refurbishment[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('refurbishments')
    .select('*')
    .eq('status', status)
    .order('created_at', { ascending: false })

  throwOnError(error, 'Failed to list refurbishments by status')
  return (data ?? []).map((row) => mapRefurbishment(row as Record<string, unknown>))
}

export async function listActiveBayAssignments(): Promise<Refurbishment[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('refurbishments')
    .select('*')
    .not('bay_id', 'is', null)
    .neq('status', 'completed')
    .order('created_at', { ascending: false })

  throwOnError(error, 'Failed to list active bay assignments')
  return (data ?? []).map((row) => mapRefurbishment(row as Record<string, unknown>))
}

export async function saveRefurbishmentReportProgress(
  refurbishmentId: string,
  expectedBayId: string,
  expectedUpdatedAt: string | null,
  fields: RefurbishmentReportFieldsInput,
): Promise<
  | { success: true; refurbishment: Refurbishment }
  | { success: false; conflict: true }
  | { success: false; conflict: false; error: string }
> {
  const supabase = await createClient()

  let query = supabase
    .from('refurbishments')
    .update({
      initial_symptoms: fields.initial_symptoms,
      error_codes: fields.error_codes,
      work_needed: fields.work_needed,
      work_performed: fields.work_performed,
      cleaning_status: fields.cleaning_status,
      test_mode_used: fields.test_mode_used,
      test_outcome: fields.test_outcome,
      final_results: fields.final_results,
      symptom_option_ids: fields.symptom_option_ids ?? null,
      symptom_notes: fields.symptom_notes ?? null,
      repair_option_ids: fields.repair_option_ids ?? null,
      repair_notes: fields.repair_notes ?? null,
      test_method_option_ids: fields.test_method_option_ids ?? null,
      test_method_notes: fields.test_method_notes ?? null,
    })
    .eq('id', refurbishmentId)
    .eq('bay_id', expectedBayId)
    .in('status', ACTIVE_REPORT_STATUSES)

  if (expectedUpdatedAt === null) {
    query = query.is('updated_at', null)
  } else {
    query = query.eq('updated_at', expectedUpdatedAt)
  }

  const { data, error } = await query.select('*').maybeSingle()

  if (error) {
    // #region agent log
    fetch('http://127.0.0.1:7657/ingest/16e57652-f765-46df-bd85-42a63c80c7c8', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Debug-Session-Id': 'fcb97f',
      },
      body: JSON.stringify({
        sessionId: 'fcb97f',
        runId: 'pre-fix',
        hypothesisId: 'H3',
        location: 'lib/data/refurbishments.ts:saveReportProgress',
        message: 'saveRefurbishmentReportProgress Supabase error',
        data: {
          code: (error as { code?: string }).code ?? null,
          message: error.message,
        },
        timestamp: Date.now(),
      }),
    }).catch(() => {})
    // #endregion
    return { success: false, conflict: false, error: error.message }
  }
  if (!data) {
    return { success: false, conflict: true }
  }

  return {
    success: true,
    refurbishment: mapRefurbishment(data as Record<string, unknown>),
  }
}

export async function updateRefurbishmentFields(
  id: string,
  input: UpdateRefurbishmentFieldsInput,
): Promise<Refurbishment> {
  const current = await getRefurbishmentById(id)
  if (!current) {
    throw new Error('Refurbishment not found')
  }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('refurbishments')
    .update(input)
    .eq('id', id)
    .select('*')
    .single()

  throwOnError(error, 'Failed to update refurbishment')
  return mapRefurbishment(data as Record<string, unknown>)
}

/** Dev-only accessor smoke test (authenticated server context required). */
export async function runRefurbishmentsAccessorSmokeTest(): Promise<{
  refurbishmentId: string
  applianceId: string
}> {
  const appliance = await createAppliance({
    title: 'Active bay accessor smoke',
    price: 0,
    type: 'Dryer',
    lifecycle_state: 'Refurbishment',
    status: 'Draft',
  })

  const created = await createRefurbishment({
    appliance_id: appliance.id,
    source: 'Smoke test',
    cost: 50,
  })

  const fetched = await getRefurbishmentById(created.id)
  if (
    !fetched ||
    fetched.appliance_id !== appliance.id ||
    fetched.source !== 'Smoke test'
  ) {
    throw new Error('getRefurbishmentById round-trip failed')
  }

  const byAppliance = await getRefurbishmentByAppliance(appliance.id)
  if (!byAppliance || byAppliance.id !== created.id) {
    throw new Error('getRefurbishmentByAppliance round-trip failed')
  }

  const stagingList = await listRefurbishmentsByStatus('staging')
  if (!stagingList.some((row) => row.id === created.id)) {
    throw new Error('listRefurbishmentsByStatus did not return smoke row')
  }

  const bays = await listBays()
  const dryerBay = bays.find(
    (bay) => bay.machine_type === 'Dryer' && bay.position === 2,
  )
  if (!dryerBay) {
    throw new Error('Smoke test requires Dryer Bay 2')
  }

  const assigned = await updateRefurbishmentFields(created.id, {
    bay_id: dryerBay.id,
    status: 'diagnostic',
    initial_symptoms: 'Smoke symptom',
  })
  if (
    assigned.bay_id !== dryerBay.id ||
    assigned.status !== 'diagnostic' ||
    assigned.initial_symptoms !== 'Smoke symptom'
  ) {
    throw new Error('updateRefurbishmentFields failed')
  }

  const activeAssignments = await listActiveBayAssignments()
  if (!activeAssignments.some((row) => row.id === created.id)) {
    throw new Error('listActiveBayAssignments did not return smoke row')
  }

  const bay = await getBayById(dryerBay.id)
  if (!bay || bay.machine_type !== 'Dryer') {
    throw new Error('getBayById round-trip failed')
  }

  const supabase = await createClient()
  const { error: deleteApplianceError } = await supabase
    .from('appliances')
    .delete()
    .eq('id', appliance.id)
  throwOnError(deleteApplianceError, 'Failed to clean up smoke appliance')

  return {
    refurbishmentId: created.id,
    applianceId: appliance.id,
  }
}
