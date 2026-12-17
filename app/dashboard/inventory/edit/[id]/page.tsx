import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { getApplianceDetailById } from '@/lib/data/appliances'
import { getRefurbishmentByAppliance } from '@/lib/data/refurbishments'
import type { Appliance, ApplianceImage } from '@/lib/types/inventory'
import EditInventoryForm from '../edit-form'

export const dynamic = 'force-dynamic'

function formatDimensionsForForm(
  dimensions: Appliance['dimensions'],
): string {
  if (!dimensions) return ''
  return JSON.stringify(dimensions)
}

function formatFeaturesForForm(features: Appliance['features']): string {
  if (!features?.length) return ''
  return features.join(', ')
}

export default async function EditInventoryPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const detail = await getApplianceDetailById(id)

  if (!detail) {
    notFound()
  }

  const { appliance, images } = detail
  const linkedRefurbishment = await getRefurbishmentByAppliance(appliance.id)
  const unfinishedRefurbishment =
    linkedRefurbishment != null && linkedRefurbishment.status !== 'completed'

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href={`/dashboard/inventory/${appliance.id}`}
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={16} /> Back to appliance
      </Link>
      <EditInventoryForm
        applianceId={appliance.id}
        lifecycleState={appliance.lifecycle_state}
        unfinishedRefurbishment={unfinishedRefurbishment}
        initialAppliance={{
          title: appliance.title,
          brand: appliance.brand,
          price: appliance.price,
          model_number: appliance.model_number,
          condition: appliance.condition,
          status: appliance.status,
          type: appliance.type,
          configuration: appliance.configuration,
          unit_type: appliance.unit_type,
          fuel: appliance.fuel,
          color: appliance.color,
          capacity: appliance.capacity,
          age: appliance.age,
          description_long: appliance.description_long,
          dimensions: formatDimensionsForForm(appliance.dimensions),
          features: formatFeaturesForForm(appliance.features),
          appliance_images: images.map((image: ApplianceImage) => ({
            id: image.id,
            photo_url: image.photo_url,
          })),
        }}
      />
    </div>
  )
}
