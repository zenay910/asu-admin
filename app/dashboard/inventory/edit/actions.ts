'use server'

import {
  deleteApplianceDualWrite,
  removeApplianceImageDualWrite,
  updateApplianceDualWrite,
} from '@/lib/inventory/appliance-dual-write'
import {
  initialInventoryFormValues,
  type InventoryFormFieldErrors,
  type InventoryFormState,
} from '../new/types'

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

export async function updateInventoryItem(
  _prevState: InventoryFormState,
  formData: FormData,
  applianceId: string,
): Promise<InventoryFormState> {
  const values = extractValues(formData)

  try {
    const { uploadedImages } = await updateApplianceDualWrite(
      applianceId,
      formData,
    )

    const successMessage =
      uploadedImages > 0
        ? `Appliance updated with ${uploadedImages} new image(s).`
        : 'Appliance saved.'

    return {
      error: null,
      success: successMessage,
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

export async function removeApplianceImage(imageId: string): Promise<void> {
  await removeApplianceImageDualWrite(imageId)
}

export async function deleteInventoryAppliance(applianceId: string): Promise<void> {
  await deleteApplianceDualWrite(applianceId)
}
