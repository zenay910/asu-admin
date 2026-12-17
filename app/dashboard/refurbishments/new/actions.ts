'use server'

import { revalidatePath } from 'next/cache'
import {
  createRefurbishment,
  getRefurbishmentByAppliance,
} from '@/lib/data/refurbishments'
import { createApplianceDualWrite } from '@/lib/inventory/appliance-dual-write'
import { createClient } from '@/lib/supabase/server'
import {
  initialRefurbishmentIntakeFormValues,
  REFURBISHMENT_INTAKE_MACHINE_TYPES,
  type RefurbishmentIntakeFieldErrors,
  type RefurbishmentIntakeFormState,
  type RefurbishmentIntakeMachineType,
} from './types'

const trackedFields = [
  'source',
  'cost',
  'model_number',
  'title',
  'brand',
  'type',
  'configuration',
  'fuel',
  'capacity',
  'age',
  'dimensions',
  'features',
  'description_long',
  'color',
] as const

const COST_PATTERN = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/

const supportedMachineTypes = new Set<string>(
  REFURBISHMENT_INTAKE_MACHINE_TYPES,
)

function extractValues(formData: FormData) {
  const values = { ...initialRefurbishmentIntakeFormValues }

  for (const field of trackedFields) {
    const raw = formData.get(field)
    values[field] = typeof raw === 'string' ? raw : ''
  }

  return values
}

function parseCost(
  raw: string,
): { ok: true; cost: number | null } | { ok: false; message: string } {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: true, cost: null }
  }
  if (!COST_PATTERN.test(trimmed)) {
    return {
      ok: false,
      message:
        'Enter a valid cost (0 or a positive amount with up to 2 decimal places), or leave blank for unknown.',
    }
  }
  return { ok: true, cost: Number(trimmed) }
}

function buildFieldErrors(message: string): RefurbishmentIntakeFieldErrors {
  const fieldErrors: RefurbishmentIntakeFieldErrors = {}

  const missingMatch = message.match(/Missing required field: ([a-z_]+)/i)
  if (missingMatch) {
    const field = missingMatch[1] as keyof RefurbishmentIntakeFieldErrors
    fieldErrors[field] = 'This field is required.'
    return fieldErrors
  }

  const invalidRequiredMatch = message.match(
    /Missing or invalid required field: ([a-z_]+)/i,
  )
  if (invalidRequiredMatch) {
    const field = invalidRequiredMatch[1] as keyof RefurbishmentIntakeFieldErrors
    fieldErrors[field] = 'Enter a valid value for this required field.'
    return fieldErrors
  }

  const invalidEnumMatch = message.match(/Invalid ([a-z_]+)\s+"/i)
  if (invalidEnumMatch) {
    const field = invalidEnumMatch[1] as keyof RefurbishmentIntakeFieldErrors
    fieldErrors[field] = message
  }

  return fieldErrors
}

function toFriendlyErrorMessage(message: string) {
  const missingMatch = message.match(/Missing required field: ([a-z_]+)/i)
  if (missingMatch) {
    const field = missingMatch[1]
    if (field === 'title') {
      return 'Please enter a title or extract specs before saving.'
    }
    return 'Please fill in the required fields and try again.'
  }

  const invalidRequiredMatch = message.match(
    /Missing or invalid required field: ([a-z_]+)/i,
  )
  if (invalidRequiredMatch) {
    return 'One of the required fields has an invalid value. Please review and try again.'
  }

  const invalidEnumMatch = message.match(/Invalid ([a-z_]+)\s+"([^"]+)"/i)
  if (invalidEnumMatch) {
    const field = invalidEnumMatch[1].replace(/_/g, ' ')
    return `Please choose a valid ${field}.`
  }

  if (
    /Product (insert|update|mirror) failed:/i.test(message) ||
    /Appliance/i.test(message) ||
    /refurbishment/i.test(message)
  ) {
    return 'We could not save this refurbishment intake. Please review your details and try again.'
  }

  return message
}

function ensureTitle(formData: FormData): void {
  const title = formData.get('title')
  if (typeof title === 'string' && title.trim()) return

  const brand = String(formData.get('brand') ?? '').trim()
  const modelNumber = String(formData.get('model_number') ?? '').trim()
  const fallback = [brand, modelNumber].filter(Boolean).join(' ').trim()
  formData.set('title', fallback || 'Refurbishment unit')
}

function sanitizeIntakeFormData(formData: FormData): void {
  formData.delete('images')
  const allowed = new Set<string>([
    ...trackedFields,
    'price',
    'status',
    'condition',
    'unit_type',
  ])
  for (const key of [...formData.keys()]) {
    if (!allowed.has(key)) {
      formData.delete(key)
    }
  }
}

async function cleanupOrphanApplianceAttempt(
  applianceId: string,
): Promise<boolean> {
  const supabase = await createClient()

  const { error: productImagesError } = await supabase
    .from('product_images')
    .delete()
    .eq('product_id', applianceId)
  if (productImagesError) return false

  const { error: applianceImagesError } = await supabase
    .from('appliance_images')
    .delete()
    .eq('appliance_id', applianceId)
  if (applianceImagesError) return false

  const { error: productError } = await supabase
    .from('products')
    .delete()
    .eq('id', applianceId)
  if (productError) return false

  const { error: applianceError } = await supabase
    .from('appliances')
    .delete()
    .eq('id', applianceId)

  return !applianceError
}

export async function createRefurbishmentIntake(
  _prevState: RefurbishmentIntakeFormState,
  formData: FormData,
): Promise<RefurbishmentIntakeFormState> {
  const values = extractValues(formData)

  const machineType = values.type.trim()
  if (!supportedMachineTypes.has(machineType)) {
    return {
      error: 'Choose Washer or Dryer before saving.',
      success: null,
      createdApplianceId: null,
      createdRefurbishmentId: null,
      savedSummary: null,
      values,
      fieldErrors: {
        type: 'This unit must be a Washer or Dryer to enter the bay workflow.',
      },
    }
  }

  const costResult = parseCost(values.cost)
  if (!costResult.ok) {
    return {
      error: costResult.message,
      success: null,
      createdApplianceId: null,
      createdRefurbishmentId: null,
      savedSummary: null,
      values,
      fieldErrors: { cost: costResult.message },
    }
  }

  sanitizeIntakeFormData(formData)
  formData.set('price', '0')
  formData.set('status', 'Draft')
  formData.set('condition', 'Good')
  formData.set('unit_type', 'Individual')
  formData.set('type', machineType)
  ensureTitle(formData)

  let applianceId: string | null = null

  try {
    const { applianceId: createdApplianceId } = await createApplianceDualWrite(
      formData,
      { lifecycle_state: 'Refurbishment' },
    )
    applianceId = createdApplianceId

    const refurbishment = await createRefurbishment({
      appliance_id: createdApplianceId,
      status: 'staging',
      source: values.source.trim() || null,
      cost: costResult.cost,
    })

    revalidatePath('/dashboard')
    revalidatePath('/dashboard/refurbishments')

    const brand = String(formData.get('brand') ?? '').trim()
    const model_number = String(formData.get('model_number') ?? '').trim()

    return {
      error: null,
      success: 'Refurbishment intake saved. Unit is in staging.',
      createdApplianceId,
      createdRefurbishmentId: refurbishment.id,
      savedSummary: {
        brand,
        type: machineType as RefurbishmentIntakeMachineType,
        model_number,
      },
      values: initialRefurbishmentIntakeFormValues,
      fieldErrors: {},
    }
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Failed to create refurbishment intake.'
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
        hypothesisId: 'H4',
        location: 'app/dashboard/refurbishments/new/actions.ts:catch',
        message: 'createRefurbishmentIntake failed',
        data: { message, hadApplianceId: Boolean(applianceId) },
        timestamp: Date.now(),
      }),
    }).catch(() => {})
    // #endregion
    if (applianceId) {
      const existingRefurbishment =
        await getRefurbishmentByAppliance(applianceId)
      if (existingRefurbishment) {
        revalidatePath('/dashboard')
        revalidatePath('/dashboard/refurbishments')

        const brand = values.brand.trim()
        const model_number = values.model_number.trim()

        return {
          error: null,
          success: 'Refurbishment intake saved. Unit is in staging.',
          createdApplianceId: applianceId,
          createdRefurbishmentId: existingRefurbishment.id,
          savedSummary: {
            brand,
            type: machineType as RefurbishmentIntakeMachineType,
            model_number,
          },
          values: initialRefurbishmentIntakeFormValues,
          fieldErrors: {},
        }
      }

      const cleaned = await cleanupOrphanApplianceAttempt(applianceId)
      if (!cleaned) {
        return {
          error:
            'The intake may have partially saved. Reload the bay board before trying again.',
          success: null,
          createdApplianceId: null,
          createdRefurbishmentId: null,
          savedSummary: null,
          values,
          fieldErrors: {},
        }
      }
    }

    return {
      error: toFriendlyErrorMessage(message),
      success: null,
      createdApplianceId: null,
      createdRefurbishmentId: null,
      savedSummary: null,
      values,
      fieldErrors: buildFieldErrors(message),
    }
  }
}