'use server'

import { revalidatePath } from 'next/cache'
import {
  buildProductPayload,
  collectImages,
  getImageOrderTokens,
  getPreUploadedImageUrls,
  uploadImageToStorage,
} from '@/app/dashboard/inventory/new/form_import.mjs'
import {
  createAppliance,
  getApplianceById,
  updateAppliance,
} from '@/lib/data/appliances'
import {
  haveMerchantCatalogFieldsChanged,
  isGoogleMerchantStorefrontVisible,
  planGoogleMerchantSyncFromStorefrontVisibility,
  primaryImageChangedForGoogle,
  runGoogleMerchantVisibilitySyncPlan,
  type GooglePrimaryImageLookupResult,
} from '@/lib/google-merchant'
import {
  applianceToProductMirrorPayload,
  inventoryPayloadToApplianceInput,
  resolveApplianceStatus,
} from '@/lib/inventory/appliance-product-mirror'
import { createClient } from '@/lib/supabase/server'
import type { Appliance, LifecycleState } from '@/lib/types/inventory'

export type CreateApplianceDualWriteOptions = {
  lifecycle_state?: LifecycleState
}

const STORAGE_BUCKET =
  process.env.NEXT_PUBLIC_SUPABASE_BUCKET || 'appliances'

const INVENTORY_PATHS = [
  '/dashboard',
  '/dashboard/inventory',
  '/dashboard/inventory/view',
  '/dashboard/inventory/new',
] as const

function storagePathFromPublicUrl(publicUrl: string): string | null {
  try {
    const url = new URL(publicUrl)
    const prefix = `/storage/v1/object/public/${STORAGE_BUCKET}/`
    const index = url.pathname.indexOf(prefix)
    if (index === -1) return null
    return decodeURIComponent(url.pathname.slice(index + prefix.length))
  } catch {
    return null
  }
}

function revalidateInventoryPaths(applianceId?: string) {
  for (const path of INVENTORY_PATHS) {
    revalidatePath(path)
  }
  if (applianceId) {
    revalidatePath(`/dashboard/inventory/edit/${applianceId}`)
    revalidatePath(`/dashboard/inventory/${applianceId}`)
  }
}

async function requireAuthUser() {
  const supabase = await createClient()
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()
  if (error || !user) {
    throw new Error('You must be logged in to manage inventory.')
  }
  return { supabase, user }
}

async function insertProductMirror(
  supabase: Awaited<ReturnType<typeof createClient>>,
  appliance: Appliance,
): Promise<void> {
  const payload = applianceToProductMirrorPayload(appliance)
  const { error } = await supabase.from('products').insert({
    id: appliance.id,
    ...payload,
  })
  if (error) {
    throw new Error(`Product mirror insert failed: ${error.message}`)
  }
}

async function updateProductMirror(
  supabase: Awaited<ReturnType<typeof createClient>>,
  appliance: Appliance,
): Promise<void> {
  const payload = applianceToProductMirrorPayload(appliance)
  const { error } = await supabase
    .from('products')
    .update(payload)
    .eq('id', appliance.id)
  if (error) {
    throw new Error(`Product mirror update failed: ${error.message}`)
  }
}

async function nextImageSortOrder(
  supabase: Awaited<ReturnType<typeof createClient>>,
  applianceId: string,
): Promise<number> {
  const { data, error } = await supabase
    .from('appliance_images')
    .select('sort_order')
    .eq('appliance_id', applianceId)
    .order('sort_order', { ascending: false })
    .limit(1)

  if (error) {
    throw new Error(`Failed to read image sort order: ${error.message}`)
  }
  const max = data?.[0]?.sort_order
  return typeof max === 'number' ? max + 1 : 0
}

async function insertMirroredImageRows(
  supabase: Awaited<ReturnType<typeof createClient>>,
  applianceId: string,
  photoUrl: string,
  sortOrder: number,
): Promise<void> {
  const { error: applianceImageError } = await supabase
    .from('appliance_images')
    .insert({
      appliance_id: applianceId,
      photo_url: photoUrl,
      sort_order: sortOrder,
    })
  if (applianceImageError) {
    throw new Error(
      `Appliance image row insert failed: ${applianceImageError.message}`,
    )
  }

  const { error: productImageError } = await supabase
    .from('product_images')
    .insert({
      product_id: applianceId,
      photo_url: photoUrl,
    })
  if (productImageError) {
    throw new Error(`Product image row insert failed: ${productImageError.message}`)
  }
}

async function syncImagesFromForm(
  supabase: Awaited<ReturnType<typeof createClient>>,
  formInput: FormData,
  applianceId: string,
): Promise<number> {
  const imagesToUpload = await collectImages(formInput)
  const preUploadedUrls = getPreUploadedImageUrls(formInput)
  let uploaded = 0
  let sortOrder = await nextImageSortOrder(supabase, applianceId)

  for (let index = 0; index < imagesToUpload.length; index += 1) {
    const url = await uploadImageToStorage(
      supabase,
      imagesToUpload[index],
      applianceId,
    )
    await insertMirroredImageRows(supabase, applianceId, url, sortOrder)
    sortOrder += 1
    uploaded += 1
  }

  for (const url of preUploadedUrls) {
    if (!url?.trim()) continue
    await insertMirroredImageRows(supabase, applianceId, url.trim(), sortOrder)
    sortOrder += 1
    uploaded += 1
  }

  return uploaded
}

async function applyImageOrderFromForm(
  supabase: Awaited<ReturnType<typeof createClient>>,
  formInput: FormData,
  applianceId: string,
): Promise<number> {
  const tokens = getImageOrderTokens(formInput)
  if (tokens.length === 0) {
    return syncImagesFromForm(supabase, formInput, applianceId)
  }

  const imagesToUpload = await collectImages(formInput)
  const newUrlByIndex = new Map<number, string>()
  let uploaded = 0

  for (let index = 0; index < imagesToUpload.length; index += 1) {
    const url = await uploadImageToStorage(
      supabase,
      imagesToUpload[index],
      applianceId,
    )
    newUrlByIndex.set(index, url)
    uploaded += 1
  }

  type OrderItem =
    | { kind: 'existing'; id: string }
    | { kind: 'new'; url: string }

  const items: OrderItem[] = []

  for (const token of tokens) {
    if (token.startsWith('existing:')) {
      const id = token.slice('existing:'.length).trim()
      if (!id) {
        throw new Error('Invalid existing image id in image order.')
      }
      items.push({ kind: 'existing', id })
      continue
    }
    if (token.startsWith('new:')) {
      const fileIndex = Number.parseInt(token.slice('new:'.length), 10)
      if (!Number.isFinite(fileIndex) || fileIndex < 0) {
        throw new Error('Invalid new image index in image order.')
      }
      const url = newUrlByIndex.get(fileIndex)
      if (!url) {
        throw new Error('New image index does not match uploaded files.')
      }
      items.push({ kind: 'new', url })
      continue
    }
    throw new Error(`Unrecognized image order token: ${token}`)
  }

  for (let sortOrder = 0; sortOrder < items.length; sortOrder += 1) {
    const item = items[sortOrder]
    if (item.kind === 'existing') {
      const { error } = await supabase
        .from('appliance_images')
        .update({ sort_order: sortOrder })
        .eq('id', item.id)
        .eq('appliance_id', applianceId)
      if (error) {
        throw new Error(`Failed to update image order: ${error.message}`)
      }
      continue
    }

    await insertMirroredImageRows(supabase, applianceId, item.url, sortOrder)
  }

  return uploaded
}

type InventoryClient = Awaited<ReturnType<typeof createClient>>

// Never infer deletion from a missing sequence. Legacy callers can omit imageOrder.
async function validateRemovals(supabase: InventoryClient, applianceId: string, data: FormData) {
  const ids = data.getAll('removedImageId').map(String)
  if (!ids.length) return []
  const kept = getImageOrderTokens(data)
    .filter((token: string) => token.startsWith('existing:'))
    .map((token: string) => token.slice('existing:'.length))
  const submitted = new Set([...kept, ...ids])
  const { data: rows, error } = await supabase.from('appliance_images')
    .select('id, photo_url').eq('appliance_id', applianceId)
  if (error || !rows || submitted.size !== ids.length + kept.length ||
      rows.length !== submitted.size || rows.some(row => !submitted.has(row.id))) {
    throw new Error('The photo list changed. Reload this appliance before removing photos.')
  }

  const removed = rows.filter(row => ids.includes(row.id))
  if (removed.some(row => rows.some(other => other.id !== row.id && other.photo_url === row.photo_url))) {
    throw new Error('Photos share a file. Resolve the duplicate before removing it.')
  }
  return removed
}

async function commitRemovals(
  supabase: InventoryClient,
  applianceId: string,
  removed: Array<{ id: string; photo_url: string }>,
): Promise<string | undefined> {
  if (!removed.length) return
  const urls = removed.map(row => row.photo_url)
  const { data: mirrors, error: mirrorError } = await supabase.from('product_images')
    .delete().eq('product_id', applianceId).in('photo_url', urls).select('*')
  if (mirrorError) throw new Error('Failed to remove storefront photos. Reload before retrying.')

  const { error } = await supabase.from('appliance_images').delete()
    .eq('appliance_id', applianceId).in('id', removed.map(row => row.id))
  if (error) {
    if (mirrors?.length) {
      const { error: restoreError } = await supabase.from('product_images').insert(mirrors)
      if (restoreError) throw new Error('Failed to restore storefront photos. Check both galleries.')
    }
    throw new Error('Failed to remove appliance photos. Reload before retrying.')
  }

  // Storage is irreversible. Only clean up this appliance's own original files.
  const paths = urls.map(storagePathFromPublicUrl).filter((path): path is string =>
    !!path && path.startsWith(`${applianceId}/original/`) && path.split('/').length === 3 &&
    !path.includes('..') && !path.endsWith('/'))
  if (paths.length) {
    try {
      const result = await supabase.storage.from(STORAGE_BUCKET).remove(paths)
      if (result.error) return 'Photos removed, but storage cleanup failed.'
    } catch {
      return 'Photos removed, but storage cleanup failed.'
    }
  }
}

/** Read-only image lookup for Google sync only; never throws. */
async function getPrimaryImagePhotoUrlForGoogle(
  supabase: InventoryClient,
  applianceId: string,
): Promise<GooglePrimaryImageLookupResult> {
  try {
    const { data: applianceImage, error: applianceImageError } = await supabase
      .from('appliance_images')
      .select('photo_url')
      .eq('appliance_id', applianceId)
      .order('sort_order', { ascending: true })
      .limit(1)
      .maybeSingle()

    if (applianceImageError) {
      console.error(
        '[appliance-dual-write] Google image lookup (appliance_images) failed:',
        applianceImageError.message,
      )
      return { status: 'lookup_failed' }
    }

    if (applianceImage?.photo_url) {
      return { status: 'ok', url: String(applianceImage.photo_url) }
    }

    const { data: productImage, error: productImageError } = await supabase
      .from('product_images')
      .select('photo_url')
      .eq('product_id', applianceId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle()

    if (productImageError) {
      console.error(
        '[appliance-dual-write] Google image lookup (product_images) failed:',
        productImageError.message,
      )
      return { status: 'lookup_failed' }
    }

    return {
      status: 'ok',
      url: productImage?.photo_url ? String(productImage.photo_url) : null,
    }
  } catch (error) {
    console.error(
      '[appliance-dual-write] Google image lookup failed:',
      error instanceof Error ? error.message : error,
    )
    return { status: 'lookup_failed' }
  }
}

async function deleteStorageForAppliance(
  supabase: Awaited<ReturnType<typeof createClient>>,
  applianceId: string,
): Promise<void> {
  const prefix = `${applianceId}/original`
  const { data: listed, error: listError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .list(`${applianceId}/original`)

  if (listError) {
    throw new Error(`Storage list failed: ${listError.message}`)
  }

  if (!listed?.length) return

  const paths = listed.map((file) => `${prefix}/${file.name}`)
  const { error: removeError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .remove(paths)

  if (removeError) {
    throw new Error(`Storage delete failed: ${removeError.message}`)
  }
}

/**
 * Create appliance (source of truth) + mirror product row and images.
 * Defaults `lifecycle_state='Intake'`, `status='Draft'`.
 */
export async function createApplianceDualWrite(
  formData: FormData,
  options: CreateApplianceDualWriteOptions = {},
): Promise<{
  applianceId: string
  uploadedImages: number
  status: Appliance['status']
}> {
  const { supabase } = await requireAuthUser()
  const productPayload = buildProductPayload(formData)
  const lifecycle_state = options.lifecycle_state ?? 'Intake'
  const resolvedStatus = resolveApplianceStatus(
    lifecycle_state,
    productPayload.status,
  )
  const insertStatus =
    resolvedStatus === 'Published' ? 'Draft' : resolvedStatus

  let applianceId: string | null = null
  let finalAppliance: Appliance | null = null
  let uploadedImages = 0

  try {
    const appliance = await createAppliance(
      inventoryPayloadToApplianceInput(productPayload, {
        lifecycle_state,
        status: insertStatus,
      }),
    )
    applianceId = appliance.id

    await insertProductMirror(supabase, appliance)
    uploadedImages = await syncImagesFromForm(
      supabase,
      formData,
      appliance.id,
    )

    finalAppliance = appliance
    if (resolvedStatus === 'Published') {
      finalAppliance = await updateAppliance(appliance.id, {
        status: 'Published',
      })
      await updateProductMirror(supabase, finalAppliance)
      const { data: product, error: productReadError } = await supabase
        .from('products')
        .select('id, status')
        .eq('id', appliance.id)
        .single()
      if (
        productReadError ||
        !product ||
        product.id !== appliance.id ||
        product.status !== 'Published'
      ) {
        throw new Error('Product mirror publication failed')
      }
    }

    revalidateInventoryPaths(appliance.id)
  } catch (error) {
    if (applianceId) {
      await supabase.from('product_images').delete().eq('product_id', applianceId)
      await supabase.from('appliance_images').delete().eq('appliance_id', applianceId)
      await supabase.from('products').delete().eq('id', applianceId)
      await supabase.from('appliances').delete().eq('id', applianceId)
    }
    throw error
  }

  if (!applianceId || !finalAppliance) {
    throw new Error('Appliance create did not complete.')
  }

  const googlePlan = planGoogleMerchantSyncFromStorefrontVisibility(
    { lifecycle_state, status: insertStatus },
    finalAppliance,
  )
  await runGoogleMerchantVisibilitySyncPlan(applianceId, googlePlan)

  return {
    applianceId,
    uploadedImages,
    status: finalAppliance.status,
  }
}

/** Update appliance + mirror product; append new images to both image tables. */
export async function updateApplianceDualWrite(
  applianceId: string,
  formData: FormData,
): Promise<{ uploadedImages: number; cleanupWarning?: string }> {
  const { supabase } = await requireAuthUser()
  const existing = await getApplianceById(applianceId)
  if (!existing) {
    throw new Error('Appliance not found.')
  }

  const prevPrimaryImageForGoogle = isGoogleMerchantStorefrontVisible(existing)
    ? await getPrimaryImagePhotoUrlForGoogle(supabase, applianceId)
    : ({ status: 'ok', url: null } satisfies GooglePrimaryImageLookupResult)

  const removed = await validateRemovals(supabase, applianceId, formData)
  const productPayload = buildProductPayload(formData)
  const resolvedStatus = resolveApplianceStatus(
    existing.lifecycle_state,
    productPayload.status,
  )

  const imagesToUpload = await collectImages(formData)
  const deferPublish =
    resolvedStatus === 'Published' &&
    existing.status !== 'Published' &&
    imagesToUpload.length > 0
  const writeStatus = deferPublish ? 'Draft' : resolvedStatus

  let appliance = await updateAppliance(
    applianceId,
    inventoryPayloadToApplianceInput(productPayload, {
      lifecycle_state: existing.lifecycle_state,
      status: writeStatus,
    }),
  )

  await updateProductMirror(supabase, appliance)
  const uploadedImages = await applyImageOrderFromForm(
    supabase,
    formData,
    applianceId,
  )

  if (deferPublish) {
    appliance = await updateAppliance(applianceId, { status: 'Published' })
    await updateProductMirror(supabase, appliance)
    const { data: product, error: productReadError } = await supabase
      .from('products')
      .select('id, status')
      .eq('id', applianceId)
      .single()
    if (
      productReadError ||
      !product ||
      product.id !== applianceId ||
      product.status !== 'Published'
    ) {
      throw new Error('Product mirror publication failed')
    }
  }

  const cleanupWarning = await commitRemovals(supabase, applianceId, removed)

  const finalAppliance = await getApplianceById(applianceId)
  if (!finalAppliance) {
    throw new Error('Appliance not found after update.')
  }

  const beforeVisible = isGoogleMerchantStorefrontVisible(existing)
  const afterVisible = isGoogleMerchantStorefrontVisible(finalAppliance)

  let relevantContentChanged = haveMerchantCatalogFieldsChanged(
    existing,
    finalAppliance,
  )

  if (beforeVisible && afterVisible) {
    const nextPrimaryImageForGoogle = await getPrimaryImagePhotoUrlForGoogle(
      supabase,
      applianceId,
    )
    if (
      primaryImageChangedForGoogle(
        prevPrimaryImageForGoogle,
        nextPrimaryImageForGoogle,
      )
    ) {
      relevantContentChanged = true
    }
  }

  const googlePlan = planGoogleMerchantSyncFromStorefrontVisibility(
    existing,
    finalAppliance,
    relevantContentChanged,
  )

  revalidateInventoryPaths(applianceId)

  await runGoogleMerchantVisibilitySyncPlan(applianceId, googlePlan)

  return { uploadedImages, cleanupWarning }
}

/** Delete appliance, mirrored product, images, and storage objects (shared id). */
export async function deleteApplianceDualWrite(applianceId: string): Promise<void> {
  const { supabase } = await requireAuthUser()

  const existing = await getApplianceById(applianceId)
  if (!existing) {
    throw new Error('Appliance not found.')
  }

  await deleteStorageForAppliance(supabase, applianceId)

  const { error: productImagesError } = await supabase
    .from('product_images')
    .delete()
    .eq('product_id', applianceId)
  if (productImagesError) {
    throw new Error(
      `Product image cascade delete failed: ${productImagesError.message}`,
    )
  }

  const { error: applianceImagesError } = await supabase
    .from('appliance_images')
    .delete()
    .eq('appliance_id', applianceId)
  if (applianceImagesError) {
    throw new Error(
      `Appliance image cascade delete failed: ${applianceImagesError.message}`,
    )
  }

  const { error: productDeleteError } = await supabase
    .from('products')
    .delete()
    .eq('id', applianceId)
  if (productDeleteError) {
    throw new Error(`Product mirror delete failed: ${productDeleteError.message}`)
  }

  const { error: applianceDeleteError } = await supabase
    .from('appliances')
    .delete()
    .eq('id', applianceId)
  if (applianceDeleteError) {
    throw new Error(`Appliance delete failed: ${applianceDeleteError.message}`)
  }

  revalidateInventoryPaths(applianceId)
}

/** Dev smoke: create → parity check → update → delete. */
export async function runApplianceDualWriteSmokeTest(): Promise<{
  applianceId: string
  productStatus: string
  imageParity: boolean
}> {
  const form = new FormData()
  form.set('title', 'F1.1 dual-write smoke')
  form.set('price', '199')
  form.set('brand', 'SmokeBrand')
  form.set('model_number', 'SMK-001')
  form.set('status', 'Published')
  form.set('condition', 'Good')
  form.set('unit_type', 'Individual')

  const { applianceId } = await createApplianceDualWrite(form)
  const supabase = await createClient()

  const { data: appliance } = await supabase
    .from('appliances')
    .select('id, title, brand, price, lifecycle_state, status')
    .eq('id', applianceId)
    .single()

  const { data: product } = await supabase
    .from('products')
    .select('id, title, brand, price, status')
    .eq('id', applianceId)
    .single()

  if (!appliance || !product) {
    throw new Error('Dual-write rows missing after create')
  }
  if (appliance.title !== product.title || appliance.brand !== product.brand) {
    throw new Error('Field parity mismatch after create')
  }
  if (appliance.lifecycle_state !== 'Intake') {
    throw new Error('Expected lifecycle_state Intake on create')
  }
  if (product.status !== 'Draft') {
    throw new Error(
      `Published must not mirror when not Listed; got product.status=${product.status}`,
    )
  }

  const updateForm = new FormData()
  updateForm.set('title', 'F1.1 dual-write smoke updated')
  updateForm.set('price', '249')
  updateForm.set('brand', 'SmokeBrand')
  updateForm.set('model_number', 'SMK-001')
  updateForm.set('status', 'Draft')
  updateForm.set('condition', 'Good')
  updateForm.set('unit_type', 'Individual')

  await updateApplianceDualWrite(applianceId, updateForm)

  const { data: productAfter } = await supabase
    .from('products')
    .select('title, status')
    .eq('id', applianceId)
    .single()

  if (productAfter?.title !== 'F1.1 dual-write smoke updated') {
    throw new Error('Product mirror not updated after edit')
  }

  const { count: applianceImageCount } = await supabase
    .from('appliance_images')
    .select('id', { count: 'exact', head: true })
    .eq('appliance_id', applianceId)

  const { count: productImageCount } = await supabase
    .from('product_images')
    .select('id', { count: 'exact', head: true })
    .eq('product_id', applianceId)

  await deleteApplianceDualWrite(applianceId)

  const { data: gone } = await supabase
    .from('appliances')
    .select('id')
    .eq('id', applianceId)
    .maybeSingle()

  if (gone) {
    throw new Error('Appliance row still present after delete')
  }

  return {
    applianceId,
    productStatus: product.status,
    imageParity: applianceImageCount === productImageCount,
  }
}
