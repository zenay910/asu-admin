'use server'

import { getApplianceById } from '@/lib/data/appliances'
import { getRefurbishmentByAppliance } from '@/lib/data/refurbishments'
import {
  deleteApplianceDualWrite,
  updateApplianceDualWrite,
} from '@/lib/inventory/appliance-dual-write'
import {
  initialInventoryFormValues,
  type InventoryFormFieldErrors,
  type InventoryFormState,
} from '../new/types'

const UNFINISHED_REPAIR_PUBLISH_ERROR =
  'This appliance is still in repair and cannot be published.'

const trackedFields = [
  'title',
  'brand',
  'model_number',
  'type',
  'configuration',
  'unit_type',
  'fuel',
  'condition',
  'status',
  'price',
  'color',
  'capacity',
  'age',
  'dimensions',
  'features',
  'description_long',
] as const

function extractValues(formData: FormData) {
  const values = { ...initialInventoryFormValues }

  for (const field of trackedFields) {
    const raw = formData.get(field)
    values[field] = typeof raw === 'string' ? raw : ''
  }

  return values
}

function buildFieldErrors(message: string): InventoryFormFieldErrors {
  const fieldErrors: InventoryFormFieldErrors = {}

  const missingMatch = message.match(/Missing required field: ([a-z_]+)/i)
  if (missingMatch) {
    const field = missingMatch[1] as keyof InventoryFormFieldErrors
    fieldErrors[field] = 'This field is required.'
    return fieldErrors
  }

  const invalidRequiredMatch = message.match(/Missing or invalid required field: ([a-z_]+)/i)
  if (invalidRequiredMatch) {
    const field = invalidRequiredMatch[1] as keyof InventoryFormFieldErrors
    fieldErrors[field] = 'Enter a valid value for this required field.'
    return fieldErrors
  }

  const invalidEnumMatch = message.match(/Invalid ([a-z_]+)\s+"/i)
  if (invalidEnumMatch) {
    const field = invalidEnumMatch[1] as keyof InventoryFormFieldErrors
    fieldErrors[field] = message
  }

  return fieldErrors
}

function toFriendlyErrorMessage(message: string) {
  const missingMatch = message.match(/Missing required field: ([a-z_]+)/i)
  if (missingMatch) {
    const field = missingMatch[1]
    if (field === 'title') return 'Please enter a title before saving.'
    if (field === 'price') return 'Please enter a price before saving.'
    return 'Please fill in the required fields and try again.'
  }

  const invalidRequiredMatch = message.match(/Missing or invalid required field: ([a-z_]+)/i)
  if (invalidRequiredMatch) {
    const field = invalidRequiredMatch[1]
    if (field === 'price') return 'Please enter a valid price (0 or greater).'
    return 'One of the required fields has an invalid value. Please review and try again.'
  }

  const invalidEnumMatch = message.match(/Invalid ([a-z_]+)\s+"([^"]+)"/i)
  if (invalidEnumMatch) {
    const field = invalidEnumMatch[1].replace(/_/g, ' ')
    return `Please choose a valid ${field}.`
  }

  if (
    /Product (insert|update|mirror) failed:/i.test(message) ||
    /Appliance/i.test(message)
  ) {
    return 'We could not save this inventory item. Please review your details and try again.'
  }

  return message
}

function rejectUpdate(
  values: ReturnType<typeof extractValues>,
  message: string,
): InventoryFormState {
  return {
    error: message,
    success: null,
    createdApplianceId: null,
    values,
    fieldErrors: {},
  }
}

function successMessageForListingAction(
  listingAction: string,
  uploadedImages: number,
): string {
  const imageSuffix =
    uploadedImages > 0 ? ` with ${uploadedImages} new image(s).` : '.'

  switch (listingAction) {
    case 'save':
      return `Saved${imageSuffix}`
    case 'publish':
      return `Published${imageSuffix}`
    case 'unpublish':
      return `Unpublished. The listing is a draft${imageSuffix}`
    case 'archive':
      return `Archived${imageSuffix}`
    default:
      return uploadedImages > 0
        ? `Appliance updated with ${uploadedImages} new image(s).`
        : 'Appliance saved.'
  }
}

async function applyListingActionToForm(
  formData: FormData,
  applianceId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const existing = await getApplianceById(applianceId)
  if (!existing) {
    return { ok: false, error: 'Appliance not found.' }
  }

  const listingActionRaw = formData.get('listing_action')
  const listingAction =
    typeof listingActionRaw === 'string' ? listingActionRaw.trim() : ''

  if (listingAction === 'save') {
    formData.set('status', existing.status ?? 'Draft')
    return { ok: true }
  }

  if (listingAction === 'publish') {
    if (existing.status === 'Sold') {
      return { ok: false, error: 'Sold appliances cannot be published.' }
    }
    if (existing.status === 'Archived') {
      return {
        ok: false,
        error: 'Archived appliances cannot be published here.',
      }
    }
    if (existing.lifecycle_state !== 'Listed') {
      return { ok: false, error: 'This appliance can no longer be published.' }
    }

    const refurbishment = await getRefurbishmentByAppliance(applianceId)
    if (refurbishment && refurbishment.status !== 'completed') {
      return { ok: false, error: UNFINISHED_REPAIR_PUBLISH_ERROR }
    }

    formData.set('status', 'Published')
    return { ok: true }
  }

  if (listingAction === 'unpublish') {
    if (
      existing.lifecycle_state !== 'Listed' ||
      existing.status !== 'Published'
    ) {
      return {
        ok: false,
        error: 'This appliance can no longer be unpublished.',
      }
    }
    formData.set('status', 'Draft')
    return { ok: true }
  }

  if (listingAction === 'archive') {
    if (existing.status === 'Sold') {
      return {
        ok: false,
        error: 'Sold appliances cannot be archived here.',
      }
    }
    formData.set('status', 'Archived')
    return { ok: true }
  }

  return { ok: true }
}

async function rejectUnfinishedRefurbishmentPublish(
  applianceId: string,
  formData: FormData,
  listingAction: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const refurbishment = await getRefurbishmentByAppliance(applianceId)
  if (!refurbishment || refurbishment.status === 'completed') {
    return { ok: true }
  }

  if (listingAction === 'publish') {
    return { ok: false, error: UNFINISHED_REPAIR_PUBLISH_ERROR }
  }

  const statusRaw = formData.get('status')
  const status = typeof statusRaw === 'string' ? statusRaw.trim() : ''
  if (status === 'Published') {
    return { ok: false, error: UNFINISHED_REPAIR_PUBLISH_ERROR }
  }

  return { ok: true }
}

export async function updateInventoryItem(
  _prevState: InventoryFormState,
  formData: FormData,
  applianceId: string,
): Promise<InventoryFormState> {
  const values = extractValues(formData)
  const listingActionRaw = formData.get('listing_action')
  const listingAction =
    typeof listingActionRaw === 'string' ? listingActionRaw.trim() : ''

  const unfinishedGate = await rejectUnfinishedRefurbishmentPublish(
    applianceId,
    formData,
    listingAction,
  )
  if (!unfinishedGate.ok) {
    return rejectUpdate(values, unfinishedGate.error)
  }

  if (listingAction) {
    const gate = await applyListingActionToForm(formData, applianceId)
    if (!gate.ok) {
      return rejectUpdate(values, gate.error)
    }
  }

  try {
    const { uploadedImages, cleanupWarning } = await updateApplianceDualWrite(
      applianceId,
      formData,
    )

    const successMessage = listingAction
      ? successMessageForListingAction(listingAction, uploadedImages)
      : uploadedImages > 0
        ? `Appliance updated with ${uploadedImages} new image(s).`
        : 'Appliance saved.'

    return {
      error: null,
      success: cleanupWarning ? `${successMessage} ${cleanupWarning}` : successMessage,
      createdApplianceId: null,
      values,
      fieldErrors: {},
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update inventory item.'

    return {
      error: toFriendlyErrorMessage(message),
      success: null,
      createdApplianceId: null,
      values,
      fieldErrors: buildFieldErrors(message),
    }
  }
}

export async function deleteInventoryAppliance(applianceId: string): Promise<void> {
  await deleteApplianceDualWrite(applianceId)
}