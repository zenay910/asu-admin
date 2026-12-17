'use server'

import { revalidatePath } from 'next/cache'
import {
  getRefurbishmentById,
  saveRefurbishmentReportProgress,
  type RefurbishmentReportFieldsInput,
} from '@/lib/data/refurbishments'
import {
  isCanonicalCleaningStatus,
  isRefurbishmentTestOutcome,
  validateRefurbishmentCompletion,
  type RefurbishmentReportFields,
} from '@/lib/operations/refurbishment-report'
import { createClient } from '@/lib/supabase/server'
import type { Refurbishment } from '@/lib/types/refurbishment'

export type RefurbishmentReportActionInput = {
  refurbishmentId: string
  expectedBayId: string
  expectedUpdatedAt: string | null
  fields: RefurbishmentReportFields
}

export type SaveRefurbishmentProgressResult =
  | {
      success: true
      refurbishment: Refurbishment
      updatedAt: string | null
    }
  | { success: false; conflict: true }
  | { success: false; error: string }

export type CompleteRefurbishmentResult =
  | {
      success: true
      applianceId: string
      refurbishmentId: string
      updatedAt: string | null
    }
  | { success: false; validationReasons: string[] }
  | { success: false; error: string; uncertain?: boolean }

function normalizeNullableField(value: string | null | undefined): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function normalizeReportFields(
  fields: RefurbishmentReportFields,
): RefurbishmentReportFieldsInput {
  return {
    initial_symptoms: normalizeNullableField(fields.initial_symptoms),
    error_codes: normalizeNullableField(fields.error_codes),
    work_needed: normalizeNullableField(fields.work_needed),
    work_performed: normalizeNullableField(fields.work_performed),
    cleaning_status: normalizeNullableField(fields.cleaning_status),
    test_mode_used: normalizeNullableField(fields.test_mode_used),
    test_outcome: fields.test_outcome,
    final_results: normalizeNullableField(fields.final_results),
    symptom_option_ids: fields.symptom_option_ids ?? null,
    symptom_notes: normalizeNullableField(fields.symptom_notes),
    repair_option_ids: fields.repair_option_ids ?? null,
    repair_notes: normalizeNullableField(fields.repair_notes),
    test_method_option_ids: fields.test_method_option_ids ?? null,
    test_method_notes: normalizeNullableField(fields.test_method_notes),
  }
}

function parseTestOutcome(
  value: RefurbishmentReportFields['test_outcome'],
): RefurbishmentReportFieldsInput['test_outcome'] | 'invalid' {
  if (value == null) return null
  if (isRefurbishmentTestOutcome(value)) return value
  return 'invalid'
}

function cleaningStatusError(
  next: string | null,
  current: string | null,
): string | null {
  if (next === null) return null
  if (isCanonicalCleaningStatus(next)) return null
  if (current != null && next === current.trim()) return null
  return 'Cleaning status must be Cleaned, Pending, or Not needed.'
}

async function resolveReportFields(
  refurbishmentId: string,
  fields: RefurbishmentReportFields,
): Promise<
  { ok: true; fields: RefurbishmentReportFieldsInput } | { ok: false; error: string }
> {
  const normalized = normalizeReportFields(fields)
  const outcome = parseTestOutcome(normalized.test_outcome)
  if (outcome === 'invalid') {
    return { ok: false, error: 'Test result is invalid.' }
  }
  normalized.test_outcome = outcome

  const current = await getRefurbishmentById(refurbishmentId)
  if (!current) {
    return { ok: false, error: 'Refurbishment not found.' }
  }

  const cleaningError = cleaningStatusError(
    normalized.cleaning_status,
    current.cleaning_status,
  )
  if (cleaningError) {
    return { ok: false, error: cleaningError }
  }

  return { ok: true, fields: normalized }
}

function revalidateRefurbishmentPaths(applianceId?: string | null): void {
  revalidatePath('/dashboard')
  revalidatePath('/dashboard/refurbishments')
  revalidatePath('/dashboard/inventory')
  revalidatePath('/dashboard/inventory/view')
  if (applianceId) {
    revalidatePath(`/dashboard/inventory/${applianceId}`)
    revalidatePath(`/dashboard/inventory/edit/${applianceId}`)
  }
}

export async function saveRefurbishmentProgress(
  input: RefurbishmentReportActionInput,
): Promise<SaveRefurbishmentProgressResult> {
  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return { success: false, error: 'You must be signed in to save progress.' }
  }

  const resolved = await resolveReportFields(
    input.refurbishmentId,
    input.fields,
  )
  if (!resolved.ok) {
    return { success: false, error: resolved.error }
  }

  const saved = await saveRefurbishmentReportProgress(
    input.refurbishmentId,
    input.expectedBayId,
    input.expectedUpdatedAt,
    resolved.fields,
  )

  if (!saved.success) {
    if (saved.conflict) {
      return { success: false, conflict: true }
    }
    return { success: false, error: saved.error }
  }

  revalidateRefurbishmentPaths(saved.refurbishment.appliance_id)

  return {
    success: true,
    refurbishment: saved.refurbishment,
    updatedAt: saved.refurbishment.updated_at,
  }
}

type CompleteRefurbishmentRpcRow = {
  refurbishment_id: string
  appliance_id: string
  updated_at: string | null
}

export async function completeRefurbishment(
  input: RefurbishmentReportActionInput,
): Promise<CompleteRefurbishmentResult> {
  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return { success: false, error: 'You must be signed in to complete a refurbishment.' }
  }

  const resolved = await resolveReportFields(
    input.refurbishmentId,
    input.fields,
  )
  if (!resolved.ok) {
    return { success: false, error: resolved.error }
  }

  const validation = validateRefurbishmentCompletion(resolved.fields)
  if (!validation.ok) {
    return { success: false, validationReasons: validation.reasons }
  }

  const { data, error } = await supabase.rpc('complete_refurbishment', {
    p_refurbishment_id: input.refurbishmentId,
    p_expected_bay_id: input.expectedBayId,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_initial_symptoms: resolved.fields.initial_symptoms,
    p_error_codes: resolved.fields.error_codes,
    p_work_needed: resolved.fields.work_needed,
    p_work_performed: resolved.fields.work_performed,
    p_cleaning_status: resolved.fields.cleaning_status,
    p_test_mode_used: resolved.fields.test_mode_used,
    p_test_outcome: resolved.fields.test_outcome,
    p_final_results: resolved.fields.final_results,
    p_symptom_option_ids: resolved.fields.symptom_option_ids,
    p_symptom_notes: resolved.fields.symptom_notes,
    p_repair_option_ids: resolved.fields.repair_option_ids,
    p_repair_notes: resolved.fields.repair_notes,
    p_test_method_option_ids: resolved.fields.test_method_option_ids,
    p_test_method_notes: resolved.fields.test_method_notes,
  })

  if (error) {
    const after = await getRefurbishmentById(input.refurbishmentId)
    if (!after) {
      return {
        success: false,
        error:
          'Completion response was unclear and the refurbishment could not be reloaded.',
        uncertain: true,
      }
    }
    if (after.status === 'completed') {
      revalidateRefurbishmentPaths(after.appliance_id)
      return {
        success: true,
        applianceId: after.appliance_id,
        refurbishmentId: after.id,
        updatedAt: after.updated_at,
      }
    }
    return { success: false, error: error.message }
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | CompleteRefurbishmentRpcRow
    | null
    | undefined

  if (!row?.appliance_id) {
    const after = await getRefurbishmentById(input.refurbishmentId)
    if (after?.status === 'completed') {
      revalidateRefurbishmentPaths(after.appliance_id)
      return {
        success: true,
        applianceId: after.appliance_id,
        refurbishmentId: after.id,
        updatedAt: after.updated_at,
      }
    }
    return {
      success: false,
      error:
        'Completion response was unclear. Reload this bay before trying again.',
      uncertain: true,
    }
  }

  revalidateRefurbishmentPaths(row.appliance_id)

  return {
    success: true,
    applianceId: String(row.appliance_id),
    refurbishmentId: String(row.refurbishment_id ?? input.refurbishmentId),
    updatedAt: row.updated_at != null ? String(row.updated_at) : null,
  }
}