'use server'

import { createApplianceDualWrite } from '@/lib/inventory/appliance-dual-write'
import {
  initialInventoryFormValues,
  type InventoryFormFieldErrors,
  type InventoryFormState,
} from './types'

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

function rejectCreate(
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

export async function createInventoryItem(
  _prevState: InventoryFormState,
  formData: FormData
): Promise<InventoryFormState> {
  const values = extractValues(formData)

  const unitTypeRaw = formData.get('unit_type')
  const unitType =
    typeof unitTypeRaw === 'string' ? unitTypeRaw.trim() : ''
  if (unitType === 'Set') {
    return rejectCreate(values, 'Only individual appliances can be added here.')
  }
  formData.set('unit_type', 'Individual')

  const listingActionRaw = formData.get('listing_action')
  const listingAction =
    typeof listingActionRaw === 'string' ? listingActionRaw.trim() : ''
  if (!listingAction || listingAction === 'draft') {
    formData.set('status', 'Draft')
  } else if (listingAction === 'publish') {
    formData.set('status', 'Published')
  } else {
    return rejectCreate(
      values,
      'Save as draft or publish. Other statuses are not accepted on this form.',
    )
  }

  if (process.env.NODE_ENV !== 'production') {
    const images = formData.getAll('images')
    const imageUrls = formData.getAll('imageUrls')

    console.log('[createInventoryItem] images:', images.length)
    console.log('[createInventoryItem] imageUrls:', imageUrls.length)
  }

  try {
    const { applianceId, uploadedImages, status } =
      await createApplianceDualWrite(formData, { lifecycle_state: 'Listed' })

    const successMessage =
      status === 'Published'
        ? `Published with ${uploadedImages} image(s).`
        : `Saved as draft with ${uploadedImages} image(s).`

    return {
      error: null,
      success: successMessage,
      createdApplianceId: applianceId,
      values: initialInventoryFormValues,
      fieldErrors: {},
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create inventory item.'

    return {
      error: toFriendlyErrorMessage(message),
      success: null,
      createdApplianceId: null,
      values,
      fieldErrors: buildFieldErrors(message),
    }
  }
}
