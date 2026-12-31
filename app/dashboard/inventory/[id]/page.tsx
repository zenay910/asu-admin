import { ArrowLeft, Pencil, Plus } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { ApplianceImageGallery } from '@/components/appliance-image-gallery'
import { notFound } from 'next/navigation'
import { AppliancePartCompatibilityManager } from '@/components/appliance-part-compatibility-manager'
import { ApplianceLifecycleControls } from '@/components/appliance-lifecycle-controls'
import { DeleteApplianceDialog } from '@/components/delete-appliance-dialog'
import { PageHeader } from '@/components/page-header'
import { ApplianceListingBadges } from '@/components/appliance-listing-badges'
import { StatusBadge } from '@/components/status-badge'
import { isShowroomListing } from '@/lib/inventory/lifecycle'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { listCompatibleParts } from '@/lib/data/part-compatibility'
import { getApplianceDetailById } from '@/lib/data/appliances'
import { getRefurbishmentByAppliance } from '@/lib/data/refurbishments'
import { createClient } from '@/lib/supabase/server'
import { GoogleMerchantPreviewSync } from '@/components/google-merchant-preview-sync'
import {
  GOOGLE_MERCHANT_PREVIEW_APPLIANCE_ID,
  isGoogleMerchantPreview,
} from '@/lib/integrations/google-merchant-preview'
import { isGoogleMerchantAdminUser } from '@/lib/integrations/google-oauth'
import { formatDateTime, formatMoney } from '@/lib/format'
import type {
  Appliance,
  ApplianceDimensions,
  ApplianceSetMemberDetail,
} from '@/lib/types/inventory'

export const dynamic = 'force-dynamic'

type PageProps = {
  params: Promise<{ id: string }>
}

function formatDimensions(dimensions: ApplianceDimensions | null): string {
  if (!dimensions) return '—'
  const parts: string[] = []
  if (dimensions.width_in != null) parts.push(`W ${dimensions.width_in}"`)
  if (dimensions.depth_in != null) parts.push(`D ${dimensions.depth_in}"`)
  if (dimensions.height_in != null) parts.push(`H ${dimensions.height_in}"`)
  if (parts.length === 0) return '—'
  const unit = dimensions.unit_of_measure ? ` (${dimensions.unit_of_measure})` : ''
  return parts.join(' × ') + unit
}

function formatFeatures(features: string[] | null): string {
  if (!features?.length) return '—'
  return features.join(', ')
}

function SpecRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[minmax(8rem,10rem)_1fr] gap-2 border-b border-border py-2 text-sm last:border-0">
      <dt className="type-label text-muted-foreground">{label}</dt>
      <dd className="text-foreground">{value}</dd>
    </div>
  )
}

function buildMemberSpecRows(
  member: ApplianceSetMemberDetail,
): Array<{ label: string; value: string }> {
  const { appliance } = member
  return [
    { label: 'Brand', value: appliance.brand || '—' },
    { label: 'Model', value: appliance.model_number || '—' },
    { label: 'Type', value: appliance.type || '—' },
    { label: 'Configuration', value: appliance.configuration || '—' },
    { label: 'Fuel', value: appliance.fuel || '—' },
    {
      label: 'Capacity',
      value: appliance.capacity != null ? String(appliance.capacity) : '—',
    },
    {
      label: 'Age',
      value: appliance.age != null ? `${appliance.age} yr` : '—',
    },
    { label: 'Dimensions', value: formatDimensions(appliance.dimensions) },
  ]
}

function buildSpecRows(
  appliance: Appliance,
  isSet: boolean,
): Array<{ label: string; value: string }> {
  if (isSet) {
    return [
      { label: 'Brand', value: appliance.brand || '—' },
      { label: 'Unit type', value: appliance.unit_type || '—' },
      { label: 'Condition', value: appliance.condition || '—' },
      { label: 'Color', value: appliance.color || '—' },
      { label: 'Features', value: formatFeatures(appliance.features) },
      { label: 'Price', value: formatMoney(appliance.price) },
      { label: 'Created', value: formatDateTime(appliance.created_at) },
      { label: 'Updated', value: formatDateTime(appliance.updated_at) },
      { label: 'ID', value: appliance.id },
    ]
  }

  return [
    { label: 'Brand', value: appliance.brand || '—' },
    { label: 'Model', value: appliance.model_number || '—' },
    { label: 'Type', value: appliance.type || '—' },
    { label: 'Configuration', value: appliance.configuration || '—' },
    { label: 'Unit type', value: appliance.unit_type || '—' },
    { label: 'Fuel', value: appliance.fuel || '—' },
    { label: 'Condition', value: appliance.condition || '—' },
    { label: 'Color', value: appliance.color || '—' },
    {
      label: 'Capacity',
      value: appliance.capacity != null ? String(appliance.capacity) : '—',
    },
    {
      label: 'Age',
      value: appliance.age != null ? `${appliance.age} yr` : '—',
    },
    { label: 'Dimensions', value: formatDimensions(appliance.dimensions) },
    { label: 'Features', value: formatFeatures(appliance.features) },
    { label: 'Price', value: formatMoney(appliance.price) },
    { label: 'Created', value: formatDateTime(appliance.created_at) },
    { label: 'Updated', value: formatDateTime(appliance.updated_at) },
    { label: 'ID', value: appliance.id },
  ]
}

export default async function ApplianceDetailPage({ params }: PageProps) {
  const { id } = await params
  const detail = await getApplianceDetailById(id)

  if (!detail) {
    notFound()
  }

  const { appliance, images, stateHistory, setMembers } = detail
  const linkedRefurbishment = await getRefurbishmentByAppliance(appliance.id)
  const unfinishedRefurbishment =
    linkedRefurbishment != null && linkedRefurbishment.status !== 'completed'
  const compatibleParts = await listCompatibleParts(appliance.id)
  const isSet = appliance.unit_type === 'Set'
  const showroomListing = isShowroomListing(
    appliance.lifecycle_state,
    appliance.status,
  )
  const setDescription = isSet
    ? [appliance.brand, `${setMembers.length} linked machines`]
        .filter(Boolean)
        .join(' · ')
    : [appliance.brand, appliance.model_number].filter(Boolean).join(' · ')

  let showGoogleMerchantPreviewSync = false

  if (isGoogleMerchantPreview() && appliance.id === GOOGLE_MERCHANT_PREVIEW_APPLIANCE_ID) {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    showGoogleMerchantPreviewSync =
      user != null &&
      isGoogleMerchantAdminUser(user.id)
  }

  return (
    <div className="space-y-8">
      <Link href="/dashboard/inventory/view"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={16} /> Back to inventory
      </Link>
      <PageHeader
        className="sm:flex-col lg:flex-row"
        title={appliance.title || appliance.model_number || 'Appliance'}
        description={setDescription}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild className="bg-[#1A1E3F] text-white hover:bg-[#30365c]">
              <Link href={`/dashboard/inventory/edit/${appliance.id}`}><Pencil /> Edit appliance</Link>
            </Button>
            {showGoogleMerchantPreviewSync ? (
              <GoogleMerchantPreviewSync
                applianceId={appliance.id}
                modelNumber={appliance.model_number}
                price={appliance.price}
              />
            ) : null}
            <Button variant="outline" asChild>
              <Link
                href={`/dashboard/parts/new?applianceId=${encodeURIComponent(appliance.id)}&model=${encodeURIComponent(appliance.model_number)}`}
              >
                <Plus /> Add part
              </Link>
            </Button>
            <DeleteApplianceDialog applianceId={appliance.id} menu />
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <ApplianceListingBadges
          lifecycleState={appliance.lifecycle_state}
          status={appliance.status}
        />
      </div>

      <ApplianceLifecycleControls
        applianceId={appliance.id}
        lifecycleState={appliance.lifecycle_state}
        status={appliance.status}
        collapseWhenShowroomListing={showroomListing}
        unfinishedRefurbishment={unfinishedRefurbishment}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Images</CardTitle>
            <CardDescription>
              {images.length
                ? `${images.length} photo${images.length === 1 ? '' : 's'}`
                : 'No images on file'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ApplianceImageGallery
              images={images.map((image) => ({
                id: image.id,
                photo_url: image.photo_url,
              }))}
              alt={appliance.title || appliance.model_number || 'Appliance'}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Description</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm text-foreground">
              {appliance.description_long?.trim() || '—'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Specifications</CardTitle>
          {isSet ? (
            <CardDescription>
              Set-level listing details. Linked machines are listed below.
            </CardDescription>
          ) : null}
        </CardHeader>
        <CardContent>
          <dl>
            {buildSpecRows(appliance, isSet).map((row) => (
              <SpecRow key={row.label} label={row.label} value={row.value} />
            ))}
          </dl>
        </CardContent>
      </Card>

      {isSet && setMembers.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Set components</CardTitle>
            <CardDescription>
              {setMembers.length} linked machine{setMembers.length === 1 ? '' : 's'}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {setMembers.map((member) => (
              <div
                key={member.member.id}
                className="rounded-lg border border-border bg-muted/20 p-4"
              >
                <div className="mb-4 flex items-start gap-3">
                  {member.primary_image_url ? (
                    <Image
                      src={member.primary_image_url}
                      alt={member.appliance.title}
                      width={72}
                      height={72}
                      unoptimized
                      className="h-[72px] w-[72px] rounded object-cover"
                    />
                  ) : (
                    <div className="flex h-[72px] w-[72px] items-center justify-center rounded bg-muted text-xs text-muted-foreground">
                      No photo
                    </div>
                  )}
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium text-foreground">
                      {member.appliance.title}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {[member.appliance.brand, member.appliance.model_number]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <Button asChild variant="link" className="h-auto p-0">
                      <Link href={`/dashboard/inventory/${member.appliance.id}`}>
                        View machine
                      </Link>
                    </Button>
                  </div>
                </div>
                <dl>
                  {buildMemberSpecRows(member).map((row) => (
                    <SpecRow
                      key={`${member.member.id}-${row.label}`}
                      label={row.label}
                      value={row.value}
                    />
                  ))}
                </dl>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Compatible parts</CardTitle>
          <CardDescription>
            Parts catalog items linked to this appliance
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AppliancePartCompatibilityManager
            applianceId={appliance.id}
            linkedParts={compatibleParts}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Lifecycle history</CardTitle>
          <CardDescription>
            Ordered state transitions (newest last)
          </CardDescription>
        </CardHeader>
        <CardContent>
          {stateHistory.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No lifecycle transitions recorded yet.
            </p>
          ) : (
            <ol className="border-l border-border pl-6">
              {stateHistory.map((entry) => (
                <li key={entry.id} className="relative pb-6 last:pb-0">
                  <span className="absolute -left-[1.6rem] top-1.5 h-3 w-3 rounded-full border-2 border-background bg-primary" />
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-foreground">
                      {entry.from_state ? (
                        <>
                          <StatusBadge
                            kind="lifecycle-state"
                            value={entry.from_state}
                          />
                          <span className="text-muted-foreground">→</span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">Initial →</span>
                      )}
                      <StatusBadge
                        kind="lifecycle-state"
                        value={entry.to_state}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(entry.created_at)}
                      {entry.reason ? ` · ${entry.reason}` : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
