import { createClient } from '@/lib/supabase/server'

const BUCKET = process.env.NEXT_PUBLIC_SUPABASE_BUCKET || 'appliances'

export async function uploadPartPhoto(partId: string, file: File): Promise<string> {
  const supabase = await createClient()
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const objectPath = `parts/${partId}/photo.${ext}`
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { error } = await supabase.storage.from(BUCKET).upload(objectPath, bytes, {
    cacheControl: '3600',
    upsert: true,
    contentType: file.type || 'image/jpeg',
  })
  if (error) {
    throw new Error(`Photo upload failed: ${error.message}`)
  }
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(objectPath)
  return data.publicUrl
}
