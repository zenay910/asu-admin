'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useAppliances } from '@/lib/hooks/use-appliances'
import { compressImageForUpload } from '@/lib/images/compress'
import { mergeAcceptedFields } from '@/lib/parts/identify/apply-fields'
import { descriptiveComponentName } from '@/lib/parts/identify/text'
import type {
  CatalogCandidate,
  IdentificationResult,
  VisualExtraction,
} from '@/lib/parts/identify/types'
import type { PartIdentification } from '@/lib/types/inventory'
import { cn } from '@/lib/utils'
import type { PartFieldEvidenceMap, PartFormValues } from './types'
import SupplierLinksSection from './supplier-links-section'

type SuggestionKey = keyof PartFieldEvidenceMap

const SUGGESTION_KEYS: SuggestionKey[] = [
  'part_number',
  'replacement_part_number',
  'name',
  'brand',
  'category',
  'description',
  'observed_marking',
]

const FIELD_LABELS: Record<SuggestionKey, string> = {
  part_number: 'Part number',
  replacement_part_number: 'Replacement number',
  name: 'Name',
  brand: 'Part manufacturer',
  category: 'Category',
  description: 'Description',
  observed_marking: 'Number on the part',
}

type Draft = {
  id: string
  title: string
  sourceUrl: string | null
  why: string | null
  distinguishingDetail: string | null
  fields: Record<SuggestionKey, string>
  origins: Record<SuggestionKey, string>
  evidence: PartFieldEvidenceMap
  selected: Record<SuggestionKey, boolean>
  touched: Record<SuggestionKey, boolean>
  identification: PartIdentification
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (typeof result !== 'string') {
        reject(new Error('Failed to read file'))
        return
      }
      resolve(result.split(',')[1] ?? '')
    }
    reader.onerror = () => reject(new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}

function emptyFields(): Record<SuggestionKey, string> {
  return {
    part_number: '',
    replacement_part_number: '',
    name: '',
    brand: '',
    category: '',
    description: '',
    observed_marking: '',
  }
}

function untouched(): Record<SuggestionKey, boolean> {
  const touched = {} as Record<SuggestionKey, boolean>
  for (const key of SUGGESTION_KEYS) touched[key] = false
  return touched
}

function selectionFor(
  values: PartFormValues,
  fields: Record<SuggestionKey, string>,
): Record<SuggestionKey, boolean> {
  const selected = {} as Record<SuggestionKey, boolean>
  for (const key of SUGGESTION_KEYS) {
    selected[key] = Boolean(fields[key].trim()) && !values[key].trim()
  }
  return selected
}

function visualToIdentification(visual: VisualExtraction | null): PartIdentification['visual'] {
  if (!visual) return null
  return {
    markings: visual.markings.map((marking) => ({
      text: marking.text,
      kind: marking.kind,
      uncertain: marking.uncertain,
      uncertaintyNote: marking.uncertaintyNote,
    })),
    componentType: visual.componentType,
    componentTypeNote: visual.componentTypeNote,
  }
}

function draftFromVisual(visual: VisualExtraction, values: PartFormValues): Draft | null {
  const marking = visual.markings.find((entry) => entry.text)?.text ?? ''
  const notes = visual.markings
    .filter((entry) => entry.uncertaintyNote)
    .map((entry) => `Marking "${entry.text}": ${entry.uncertaintyNote}`)
  const name = visual.componentType ? descriptiveComponentName(visual.componentType) : ''
  if (!marking && !name && notes.length === 0) return null
  const fields = {
    ...emptyFields(),
    observed_marking: marking,
    name,
    category: name,
    description: [...notes, visual.componentTypeNote].filter(Boolean).join('\n'),
  }
  const evidence: PartFieldEvidenceMap = {}
  if (marking) evidence.observed_marking = 'visual'
  if (name) {
    evidence.name = 'visual'
    evidence.category = 'visual'
  }
  if (fields.description) evidence.description = 'visual'
  return {
    id: 'visual',
    title: 'From the photo',
    sourceUrl: null,
    why: visual.componentType
      ? `The photo suggests ${visual.componentType}. That is not a catalog part number.`
      : 'These characters were read from the photo.',
    distinguishingDetail: null,
    fields,
    origins: { ...fields },
    evidence,
    selected: selectionFor(values, fields),
    touched: untouched(),
    identification: {
      visual: visualToIdentification(visual),
      acceptedSourceUrl: null,
      fieldEvidence: evidence,
      compatibleModels: [],
    },
  }
}

function draftFromCandidate(
  candidate: CatalogCandidate,
  visual: VisualExtraction | null,
  values: PartFormValues,
  index: number,
): Draft {
  const name = candidate.name
    ? descriptiveComponentName(candidate.name)
    : visual?.componentType
      ? descriptiveComponentName(visual.componentType)
      : ''
  const fields = {
    ...emptyFields(),
    part_number: candidate.originalPartNumber ?? '',
    replacement_part_number: candidate.replacementPartNumber ?? '',
    name,
    brand: candidate.manufacturer ?? '',
    category: candidate.componentType ? descriptiveComponentName(candidate.componentType) : '',
    description: [candidate.why, candidate.distinguishingDetail].filter(Boolean).join('\n'),
    observed_marking: values.observed_marking,
  }
  const evidence: PartFieldEvidenceMap = {}
  if (fields.part_number) evidence.part_number = 'catalog'
  if (fields.replacement_part_number) evidence.replacement_part_number = 'catalog'
  if (candidate.name) evidence.name = 'catalog'
  else if (name) evidence.name = 'visual'
  if (fields.brand) evidence.brand = 'catalog'
  if (candidate.componentType) evidence.category = 'catalog'
  if (fields.description) evidence.description = 'catalog'
  if (values.observed_marking) evidence.observed_marking = 'visual'
  return {
    id: `${candidate.sourceUrl}-${index}`,
    title: candidate.sourceTitle || 'Catalog page',
    sourceUrl: candidate.sourceUrl,
    why: candidate.why,
    distinguishingDetail: candidate.distinguishingDetail,
    fields,
    origins: { ...fields },
    evidence,
    selected: selectionFor(values, fields),
    touched: untouched(),
    identification: {
      visual: visualToIdentification(visual),
      acceptedSourceUrl: candidate.sourceUrl,
      fieldEvidence: evidence,
      compatibleModels: candidate.compatibleModels,
    },
  }
}

function EvidenceBadge({ source }: { source?: 'visual' | 'catalog' }) {
  if (!source) return null
  return (
    <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
      {source === 'catalog' ? 'Catalog' : 'From the photo'}
    </span>
  )
}

export default function PartIdentificationPanel({
  values,
  onChange,
  onApply,
  photoFile,
  onPhotoFile,
  existingPhotoUrl,
  linksKey = 'editing',
}: {
  values: PartFormValues
  onChange: (patch: Partial<PartFormValues>) => void
  onApply: (
    next: PartFormValues,
    evidence: PartFieldEvidenceMap,
    identification: PartIdentification,
  ) => void
  photoFile: File | null
  onPhotoFile: (file: File | null) => void
  existingPhotoUrl?: string | null
  linksKey?: string
}) {
  const { appliances, loading: appliancesLoading } = useAppliances()
  const cameraRef = useRef<HTMLInputElement>(null)
  const uploadRef = useRef<HTMLInputElement>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [result, setResult] = useState<IdentificationResult | null>(null)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [seenLinksKey, setSeenLinksKey] = useState(linksKey)
  const linksReset = seenLinksKey !== linksKey
  if (linksReset) {
    setSeenLinksKey(linksKey)
    setResult(null)
    setDrafts([])
  }
  const activeResult = linksReset ? null : result
  const shownDrafts = linksReset ? [] : drafts

  useEffect(() => {
    if (!photoFile) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(photoFile)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [photoFile])

  const applianceOptions = useMemo(() => {
    const options = appliances.map((appliance) => ({
      id: appliance.id,
      label: [appliance.brand, appliance.model_number, appliance.title]
        .filter(Boolean)
        .join(' · '),
      modelNumber: appliance.model_number,
      brand: appliance.brand,
    }))
    if (
      values.source_appliance_id &&
      !options.some((option) => option.id === values.source_appliance_id)
    ) {
      options.unshift({
        id: values.source_appliance_id,
        label: values.source_model_number || 'Selected appliance',
        modelNumber: values.source_model_number,
        brand: '',
      })
    }
    return options
  }, [appliances, values.source_appliance_id, values.source_model_number])

  const onPhoto = async (file: File | null) => {
    setLookupError(null)
    if (!file) {
      onPhotoFile(null)
      return
    }
    try {
      onPhotoFile(await compressImageForUpload(file))
    } catch {
      onPhotoFile(file)
    }
  }

  const identify = async () => {
    setPending(true)
    setLookupError(null)
    try {
      const source = applianceOptions.find((option) => option.id === values.source_appliance_id)
      const payload: Record<string, string> = {
        observedMarking: values.observed_marking,
        sourceModelNumber: values.source_model_number,
        applianceBrand: source?.brand ?? '',
      }
      if (photoFile) {
        payload.image = await fileToBase64(photoFile)
        payload.mimeType = photoFile.type || 'image/jpeg'
      }
      const response = await fetch('/api/parts/identify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body = (await response.json().catch(() => null)) as {
        error?: string
        result?: IdentificationResult
      } | null
      if (!response.ok || !body?.result) {
        setLookupError(
          body?.error || 'Lookup failed. The form and photo were not changed.',
        )
        return
      }
      const nextDrafts: Draft[] = []
      if (body.result.visual) {
        const visualDraft = draftFromVisual(body.result.visual, values)
        if (visualDraft) nextDrafts.push(visualDraft)
      }
      body.result.candidates.forEach((candidate, index) => {
        nextDrafts.push(draftFromCandidate(candidate, body.result?.visual ?? null, values, index))
      })
      setResult(body.result)
      setDrafts(nextDrafts)
    } catch {
      setLookupError('Lookup failed. The form and photo were not changed.')
    } finally {
      setPending(false)
    }
  }

  const updateDraft = (id: string, key: SuggestionKey, value: string) => {
    setDrafts((current) =>
      current.map((draft) => {
        if (draft.id !== id) return draft
        const evidence = { ...draft.evidence }
        if (value !== draft.origins[key]) delete evidence[key]
        return { ...draft, fields: { ...draft.fields, [key]: value }, evidence }
      }),
    )
  }

  const toggleDraft = (id: string, key: SuggestionKey, checked: boolean) => {
    setDrafts((current) =>
      current.map((draft) =>
        draft.id === id
          ? {
              ...draft,
              selected: { ...draft.selected, [key]: checked },
              touched: { ...draft.touched, [key]: true },
            }
          : draft,
      ),
    )
  }

  const applyDraft = (draft: Draft) => {
    const replaceKeys = SUGGESTION_KEYS.filter((key) => {
      if (!draft.selected[key] || !draft.fields[key].trim()) return false
      if (!values[key].trim()) return true
      return draft.touched[key]
    })
    const merged = mergeAcceptedFields(values, draft.fields, replaceKeys)
    const evidence: PartFieldEvidenceMap = {}
    for (const key of replaceKeys) {
      if (draft.evidence[key]) evidence[key] = draft.evidence[key]
    }
    const modelMatches = draft.identification.compatibleModels.some(
      (model) => model.toLowerCase() === values.source_model_number.trim().toLowerCase(),
    )
    const identification: PartIdentification = {
      ...draft.identification,
      fieldEvidence: evidence,
    }
    onApply(
      {
        ...merged,
        identification: JSON.stringify(identification),
        record_compatibility:
          draft.identification.acceptedSourceUrl &&
          modelMatches &&
          values.source_appliance_id
            ? 'true'
            : 'false',
      },
      evidence,
      identification,
    )
  }

  const canIdentify = Boolean(
    photoFile || values.observed_marking.trim() || values.source_model_number.trim(),
  )

  return (
    <div className="space-y-4 rounded-lg border border-border bg-muted/30 p-4">
      <div>
        <p className="text-sm font-semibold text-foreground">Identify part</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Photograph the part or its label, type the number printed on it, or do both.
          The number on the part stays separate from the appliance model number.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="observed_marking">Number on the part</Label>
          <Input
            id="observed_marking"
            name="observed_marking"
            value={values.observed_marking}
            onChange={(event) => onChange({ observed_marking: event.target.value })}
            className="font-mono"
            placeholder="As printed, including zeros"
            autoComplete="off"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="source_model_number">Appliance model number</Label>
          <Input
            id="source_model_number"
            name="source_model_number"
            value={values.source_model_number}
            onChange={(event) => onChange({ source_model_number: event.target.value })}
            className="font-mono"
            placeholder="Complete model, including suffix"
            autoComplete="off"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="source_appliance_id">Source appliance</Label>
        <select
          id="source_appliance_id"
          name="source_appliance_id"
          value={values.source_appliance_id}
          disabled={appliancesLoading}
          onChange={(event) => {
            const id = event.target.value
            if (!id) {
              onChange({ source_appliance_id: '' })
              return
            }
            const selected = applianceOptions.find((option) => option.id === id)
            onChange({
              source_appliance_id: id,
              source_model_number: selected?.modelNumber || values.source_model_number,
            })
          }}
          className={cn(
            'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm',
            'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          )}
        >
          <option value="">No source appliance</option>
          {applianceOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">
          Choosing an appliance copies its model number. It does not by itself mark this part as compatible.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(event) => {
            void onPhoto(event.target.files?.[0] ?? null)
            event.target.value = ''
          }}
        />
        <input
          ref={uploadRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(event) => {
            void onPhoto(event.target.files?.[0] ?? null)
            event.target.value = ''
          }}
        />
        <Button type="button" variant="secondary" onClick={() => cameraRef.current?.click()}>
          Take photo
        </Button>
        <Button type="button" variant="secondary" onClick={() => uploadRef.current?.click()}>
          Upload photo
        </Button>
        <Button type="button" onClick={() => void identify()} disabled={!canIdentify || pending}>
          {pending ? 'Looking up…' : 'Look up part'}
        </Button>
        {photoFile || previewUrl ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onPhotoFile(null)}>
            Remove photo
          </Button>
        ) : null}
      </div>

      {previewUrl || existingPhotoUrl ? (
        <div className="inline-block overflow-hidden rounded-md border border-border">
          <Image
            src={previewUrl || existingPhotoUrl || ''}
            alt="Part photo"
            width={256}
            height={160}
            unoptimized
            className="h-40 w-auto object-contain"
          />
        </div>
      ) : null}

      {lookupError ? (
        <div
          className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/40 dark:text-amber-300"
          role="alert"
        >
          {lookupError}
        </div>
      ) : null}

      {activeResult?.visualError ? (
        <div
          className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/40 dark:text-amber-300"
          role="status"
        >
          {activeResult.visualError}
        </div>
      ) : null}

      <SupplierLinksSection
        key={linksKey}
        initialJson={values.supplier_links}
        found={activeResult?.supplierLinks ?? []}
        shortcuts={activeResult?.supplierShortcuts ?? []}
        observedMarking={values.observed_marking}
        sourceModelNumber={values.source_model_number}
      />

      {activeResult?.providerMessage ? (
        <div className="rounded-md border border-border bg-background px-3 py-2 text-sm text-muted-foreground" role="status">
          {activeResult.providerMessage}
        </div>
      ) : null}

      {activeResult && activeResult.inventoryMatches.length > 0 ? (
        <div className="space-y-2 rounded-md border border-border bg-background p-3" role="status">
          <p className="text-sm font-medium text-foreground">Already in inventory</p>
          <p className="text-xs text-muted-foreground">
            Open the existing part and use Adjust stock. This lookup does not create a duplicate or change the quantity.
          </p>
          <ul className="space-y-2">
            {activeResult.inventoryMatches.map((match) => (
              <li key={match.id} className="text-sm">
                <Link href={`/dashboard/parts/${match.id}`} className="font-medium underline underline-offset-2">
                  Open {match.name} to adjust stock
                </Link>
                <p className="text-xs text-muted-foreground">
                  {match.matchedOn === 'part_number'
                    ? 'Matches the stocked part number'
                    : match.matchedOn === 'observed_marking'
                      ? 'Matches the marking saved on this part'
                      : 'Matches the replacement number saved on this part'}{' '}
                  <span className="font-mono">{match.matchedIdentifier}</span>
                  {' · '}
                  {match.quantityOnHand} on hand
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {activeResult?.visual?.markings.some((marking) => marking.kind !== 'possible_identifier') ? (
        <p className="text-xs text-muted-foreground">
          A logo, casting number, housing number, or supplier code is only a search clue until a catalog page says what it identifies.
        </p>
      ) : null}

      {shownDrafts.map((draft) => (
        <div key={draft.id} className="space-y-3 rounded-md border border-border bg-background p-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-medium text-foreground">{draft.title}</p>
              <EvidenceBadge source={draft.id === 'visual' ? 'visual' : 'catalog'} />
            </div>
            {draft.why ? <p className="text-xs text-muted-foreground">{draft.why}</p> : null}
            {draft.distinguishingDetail ? (
              <p className="text-xs text-foreground">Detail: {draft.distinguishingDetail}</p>
            ) : null}
            {draft.sourceUrl ? (
              <a
                href={draft.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium underline underline-offset-2"
              >
                {draft.sourceUrl}
              </a>
            ) : null}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {SUGGESTION_KEYS.map((key) => (
              <div key={key} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`${draft.id}-${key}`} className="flex items-center gap-2">
                    {FIELD_LABELS[key]}
                    <EvidenceBadge source={draft.evidence[key]} />
                  </Label>
                  <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={
                        draft.selected[key] &&
                        (!values[key].trim() || draft.touched[key])
                      }
                      onChange={(event) => toggleDraft(draft.id, key, event.target.checked)}
                    />
                    {values[key].trim() ? 'Replace' : 'Apply'}
                  </label>
                </div>
                {key === 'description' ? (
                  <Textarea
                    id={`${draft.id}-${key}`}
                    rows={2}
                    value={draft.fields[key]}
                    onChange={(event) => updateDraft(draft.id, key, event.target.value)}
                  />
                ) : (
                  <Input
                    id={`${draft.id}-${key}`}
                    value={draft.fields[key]}
                    onChange={(event) => updateDraft(draft.id, key, event.target.value)}
                    className={key.includes('part') || key === 'observed_marking' ? 'font-mono' : undefined}
                  />
                )}
              </div>
            ))}
          </div>
          <Button type="button" size="sm" onClick={() => applyDraft(draft)}>
            Apply selected fields
          </Button>
        </div>
      ))}

      <input type="hidden" name="identification" value={values.identification} />
      <input type="hidden" name="record_compatibility" value={values.record_compatibility} />
    </div>
  )
}
