'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useActionState } from 'react'
import { useFormStatus } from 'react-dom'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { PartStatus } from '@/lib/types/inventory'
import { createPartItem, updatePartItem } from './actions'
import PartIdentificationPanel from './identification-panel'
import {
  initialPartFormState,
  type PartFieldEvidenceMap,
  type PartFormState,
  type PartFormValues,
} from './types'

type PartFormProps = {
  mode: 'create' | 'edit'
  partId?: string
  initialValues?: PartFormValues
  quantityOnHand?: number
  existingPhotoUrl?: string | null
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return <p className="text-sm text-destructive">{message}</p>
}

function EvidenceBadge({ source }: { source?: 'visual' | 'catalog' }) {
  if (!source) return null
  return (
    <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
      {source === 'catalog' ? 'Catalog' : 'From the photo'}
    </span>
  )
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" disabled={pending}>
      {pending ? 'Saving…' : label}
    </Button>
  )
}

export default function PartForm({
  mode,
  partId,
  initialValues,
  quantityOnHand,
  existingPhotoUrl,
}: PartFormProps) {
  const action =
    mode === 'create'
      ? createPartItem
      : (prev: PartFormState, formData: FormData) =>
          updatePartItem(prev, formData, partId as string)

  const [state, formAction] = useActionState(action, {
    ...initialPartFormState,
    values: initialValues ?? initialPartFormState.values,
  })
  const [values, setValues] = useState<PartFormValues>(
    initialValues ?? initialPartFormState.values,
  )
  const [evidence, setEvidence] = useState<PartFieldEvidenceMap>({})
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [seenActionState, setSeenActionState] = useState(state)

  if (seenActionState !== state) {
    setSeenActionState(state)
    if (state.error || state.success) {
      setValues(state.values)
    }
    if (state.success) {
      setPhotoFile(null)
      setEvidence({})
    }
  }

  const setField =
    (field: keyof PartFormValues) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      const next = event.target.value
      setValues((current) => ({ ...current, [field]: next }))
      if (field in evidence) {
        setEvidence((current) => {
          const copy = { ...current }
          delete copy[field as keyof PartFieldEvidenceMap]
          return copy
        })
      }
    }

  const handleFormAction = (formData: FormData) => {
    if (photoFile) formData.set('part_photo', photoFile)
    formAction(formData)
  }

  return (
    <form action={handleFormAction} className="space-y-5">
      {state.error ? (
        <div
          className="rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          role="alert"
        >
          {state.error}
        </div>
      ) : null}

      {state.success ? (
        <div className="space-y-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/40 dark:text-emerald-300">
          <p>{state.success}</p>
          {state.partId ? (
            <Link
              href={`/dashboard/parts/${state.partId}`}
              className="font-medium underline underline-offset-2"
            >
              View part
            </Link>
          ) : null}
        </div>
      ) : null}

      <PartIdentificationPanel
        linksKey={state.success ?? 'editing'}
        values={values}
        existingPhotoUrl={existingPhotoUrl}
        photoFile={photoFile}
        onPhotoFile={setPhotoFile}
        onChange={(patch) => setValues((current) => ({ ...current, ...patch }))}
        onApply={(next, nextEvidence) => {
          setValues(next)
          setEvidence(nextEvidence)
        }}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="part_number" className="flex items-center gap-2">
            Part number
            <EvidenceBadge source={evidence.part_number} />
          </Label>
          <Input
            id="part_number"
            name="part_number"
            value={values.part_number}
            onChange={setField('part_number')}
            aria-invalid={Boolean(state.fieldErrors.part_number)}
            className="font-mono"
            placeholder="Leave blank if it is not known"
          />
          <FieldError message={state.fieldErrors.part_number} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="replacement_part_number" className="flex items-center gap-2">
            Replacement number
            <EvidenceBadge source={evidence.replacement_part_number} />
          </Label>
          <Input
            id="replacement_part_number"
            name="replacement_part_number"
            value={values.replacement_part_number}
            onChange={setField('replacement_part_number')}
            className="font-mono"
            placeholder="Only when a catalog lists one"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="name" className="flex items-center gap-2">
          Name
          <EvidenceBadge source={evidence.name} />
        </Label>
        <Input
          id="name"
          name="name"
          required
          value={values.name}
          onChange={setField('name')}
          aria-invalid={Boolean(state.fieldErrors.name)}
        />
        <FieldError message={state.fieldErrors.name} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="description" className="flex items-center gap-2">
          Description
          <EvidenceBadge source={evidence.description} />
        </Label>
        <Textarea
          id="description"
          name="description"
          rows={3}
          value={values.description}
          onChange={setField('description')}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="brand" className="flex items-center gap-2">
            Brand
            <EvidenceBadge source={evidence.brand} />
          </Label>
          <Input id="brand" name="brand" value={values.brand} onChange={setField('brand')} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="category" className="flex items-center gap-2">
            Category
            <EvidenceBadge source={evidence.category} />
          </Label>
          <Input
            id="category"
            name="category"
            value={values.category}
            onChange={setField('category')}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="location">Location</Label>
          <Input
            id="location"
            name="location"
            value={values.location}
            onChange={setField('location')}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {mode === 'create' ? (
          <div className="space-y-2">
            <Label htmlFor="quantity_on_hand">Quantity on hand</Label>
            <Input
              id="quantity_on_hand"
              name="quantity_on_hand"
              type="number"
              min="0"
              step="1"
              value={values.quantity_on_hand}
              onChange={setField('quantity_on_hand')}
            />
          </div>
        ) : (
          <div className="space-y-2">
            <Label>Quantity on hand</Label>
            <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm tabular-nums">
              {quantityOnHand ?? '—'}
              <span className="mt-1 block text-xs text-muted-foreground">
                Adjust stock from the part detail page to change quantity.
              </span>
            </p>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="reorder_threshold">Reorder threshold</Label>
          <Input
            id="reorder_threshold"
            name="reorder_threshold"
            type="number"
            min="0"
            step="1"
            value={values.reorder_threshold}
            onChange={setField('reorder_threshold')}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="unit_cost">Unit cost</Label>
          <Input
            id="unit_cost"
            name="unit_cost"
            type="number"
            min="0"
            step="0.01"
            value={values.unit_cost}
            onChange={setField('unit_cost')}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="unit_price">Unit price</Label>
          <Input
            id="unit_price"
            name="unit_price"
            type="number"
            min="0"
            step="0.01"
            value={values.unit_price}
            onChange={setField('unit_price')}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="status">Status</Label>
        <select
          id="status"
          name="status"
          value={values.status}
          onChange={setField('status')}
          className={cn(
            'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm',
            'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          )}
        >
          {(['Active', 'Discontinued'] as PartStatus[]).map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap gap-3 pt-2">
        <SubmitButton label={mode === 'create' ? 'Create part' : 'Save changes'} />
        <Button type="button" variant="outline" asChild>
          <Link href="/dashboard/parts">Cancel</Link>
        </Button>
      </div>
    </form>
  )
}
