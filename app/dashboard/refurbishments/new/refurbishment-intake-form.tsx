'use client'

import Image from 'next/image'
import Link from 'next/link'
import {
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useFormStatus } from 'react-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { compressImageForUpload } from '@/lib/images/compress'
import { cn } from '@/lib/utils'
import { createRefurbishmentIntake } from './actions'
import {
  initialRefurbishmentIntakeFormState,
  REFURBISHMENT_INTAKE_MACHINE_TYPES,
  type RefurbishmentIntakeMachineType,
} from './types'

type SpecFormValues = {
  title: string
  brand: string
  configuration: string
  fuel: string
  capacity: string
  age: string
  features: string
  description_long: string
  color: string
}

const emptySpecValues: SpecFormValues = {
  title: '',
  brand: '',
  configuration: '',
  fuel: '',
  capacity: '',
  age: '',
  features: '',
  description_long: '',
  color: '',
}

const COST_PATTERN = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/

const ADVANCED_ERROR_FIELDS = [
  'title',
  'configuration',
  'fuel',
  'capacity',
  'age',
  'color',
  'dimensions',
  'features',
  'description_long',
] as const

type EntryMode = 'choose' | 'manual'

function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return <p className="text-sm text-red-700 dark:text-red-300">{message}</p>
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result as string
      resolve(result.split(',')[1] ?? '')
    }
    reader.onerror = () => reject(new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}

function buildDimensionsJson(
  width: string,
  depth: string,
  height: string,
): string | null {
  const parseNum = (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) return null
    const value = Number(trimmed)
    return Number.isFinite(value) ? value : null
  }
  const width_in = parseNum(width)
  const depth_in = parseNum(depth)
  const height_in = parseNum(height)
  if (width_in == null && depth_in == null && height_in == null) {
    return null
  }
  return JSON.stringify({
    width_in,
    depth_in,
    height_in,
    unit_of_measure: 'inches',
  })
}

function mapExtractedMachineType(raw: unknown): {
  machineType: RefurbishmentIntakeMachineType | ''
  extractedLabel: string | null
} {
  if (raw === 'Washer' || raw === 'Dryer') {
    return { machineType: raw, extractedLabel: null }
  }
  if (raw == null || raw === '') {
    return { machineType: '', extractedLabel: null }
  }
  return {
    machineType: '',
    extractedLabel: String(raw),
  }
}

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" disabled={pending || disabled}>
      {pending || disabled ? 'Saving...' : 'Save intake'}
    </Button>
  )
}

export default function RefurbishmentIntakeForm() {
  const [state, formAction] = useActionState(
    createRefurbishmentIntake,
    initialRefurbishmentIntakeFormState,
  )

  const [source, setSource] = useState('')
  const [cost, setCost] = useState('')
  const [modelNumber, setModelNumber] = useState('')
  const [machineType, setMachineType] = useState<
    RefurbishmentIntakeMachineType | ''
  >('')
  const [extractedTypeLabel, setExtractedTypeLabel] = useState<string | null>(
    null,
  )
  const [specValues, setSpecValues] = useState<SpecFormValues>(emptySpecValues)
  const [dimensionWidth, setDimensionWidth] = useState('')
  const [dimensionDepth, setDimensionDepth] = useState('')
  const [dimensionHeight, setDimensionHeight] = useState('')
  const [suggestedYear, setSuggestedYear] = useState<string | null>(null)
  const [entryMode, setEntryMode] = useState<EntryMode>('choose')
  const [tagPreview, setTagPreview] = useState<string | null>(null)
  const [isExtracting, setIsExtracting] = useState(false)
  const [extractError, setExtractError] = useState<string | null>(null)
  const [extractSuccess, setExtractSuccess] = useState(false)
  const [showSuccessBanner, setShowSuccessBanner] = useState(false)
  const [clientFieldErrors, setClientFieldErrors] = useState<{
    type?: string
    cost?: string
  }>({})

  const scanInputRef = useRef<HTMLInputElement>(null)
  const chooseInputRef = useRef<HTMLInputElement>(null)
  const previewUrlRef = useRef<string | null>(null)
  const extractGenerationRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const submitLockRef = useRef(false)
  const [submitLocked, setSubmitLocked] = useState(false)

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = null
    }
  }, [])

  const resetIntakeForm = useCallback(() => {
    abortRef.current?.abort()
    revokePreview()
    setSource('')
    setCost('')
    setModelNumber('')
    setMachineType('')
    setExtractedTypeLabel(null)
    setSpecValues(emptySpecValues)
    setDimensionWidth('')
    setDimensionDepth('')
    setDimensionHeight('')
    setSuggestedYear(null)
    setEntryMode('choose')
    setTagPreview(null)
    setIsExtracting(false)
    setExtractError(null)
    setExtractSuccess(false)
    setShowSuccessBanner(false)
    setClientFieldErrors({})
    submitLockRef.current = false
    setSubmitLocked(false)
    if (scanInputRef.current) scanInputRef.current.value = ''
    if (chooseInputRef.current) chooseInputRef.current.value = ''
  }, [revokePreview])

  useEffect(() => {
    return () => {
      revokePreview()
      abortRef.current?.abort()
    }
  }, [revokePreview])

  useEffect(() => {
    if (state.success) {
      setShowSuccessBanner(true)
      submitLockRef.current = false
      setSubmitLocked(false)
    }
    if (state.error) {
      submitLockRef.current = false
      setSubmitLocked(false)
    }
  }, [state.success, state.error])

  const hasAdvancedFieldErrors = ADVANCED_ERROR_FIELDS.some(
    (field) => Boolean(state.fieldErrors[field]),
  )

  const setSpecField =
    (field: keyof SpecFormValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setSpecValues((prev) => ({ ...prev, [field]: e.target.value }))

  const applyExtractionResult = useCallback(
    (data: Record<string, unknown>, modelAtStart: string, generation: number) => {
      if (generation !== extractGenerationRef.current) return

      const dims = data.dimensions as
        | {
            width_in?: number | null
            depth_in?: number | null
            height_in?: number | null
          }
        | null
        | undefined

      if (dims && typeof dims === 'object') {
        if (dims.width_in != null) {
          setDimensionWidth(String(dims.width_in))
        }
        if (dims.depth_in != null) {
          setDimensionDepth(String(dims.depth_in))
        }
        if (dims.height_in != null) {
          setDimensionHeight(String(dims.height_in))
        }
      }

      const { machineType: extracted, extractedLabel } = mapExtractedMachineType(
        data.type,
      )
      setExtractedTypeLabel(extractedLabel)
      if (extracted) {
        setMachineType(extracted)
      } else if (extractedLabel) {
        setMachineType('')
      }

      setSpecValues({
        title: String(data.title ?? ''),
        brand: String(data.brand ?? ''),
        configuration: String(data.configuration ?? ''),
        fuel: String(data.fuel ?? ''),
        capacity: data.capacity != null ? String(data.capacity) : '',
        age: '',
        features: Array.isArray(data.features)
          ? data.features.map(String).join(', ')
          : '',
        description_long: String(data.description_long ?? ''),
        color: String(data.color ?? ''),
      })

      if (data.manufacture_year != null) {
        setSuggestedYear(String(data.manufacture_year))
      } else {
        setSuggestedYear(null)
      }

      setModelNumber((current) => {
        if (current === modelAtStart && data.model_number != null) {
          return String(data.model_number)
        }
        return current
      })

      setExtractSuccess(true)
    },
    [],
  )

  const runExtraction = useCallback(
    async (
      payload: {
        image?: string
        mimeType?: string
        modelNumber?: string
      },
      modelAtStart: string,
    ) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      const generation = ++extractGenerationRef.current
      setIsExtracting(true)
      setExtractError(null)
      setExtractSuccess(false)

      try {
        const response = await fetch('/api/extract-appliance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        })

        if (generation !== extractGenerationRef.current) return

        if (!response.ok) {
          const body = await response.json().catch(() => null)
          const detail =
            body &&
            typeof body === 'object' &&
            'error' in body &&
            typeof (body as { error: unknown }).error === 'string'
              ? (body as { error: string }).error
              : null
          throw new Error(detail ?? 'Extraction failed')
        }

        const data = (await response.json()) as Record<string, unknown>
        applyExtractionResult(data, modelAtStart, generation)
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return
        if (generation !== extractGenerationRef.current) return
        setExtractError(
          'Could not read the label or model. You can edit the fields below or try again.',
        )
      } finally {
        if (generation === extractGenerationRef.current) {
          setIsExtracting(false)
        }
      }
    },
    [applyExtractionResult],
  )

  const handlePhotoFile = async (file: File | undefined) => {
    if (!file) return
    const modelAtStart = modelNumber

    revokePreview()
    const url = URL.createObjectURL(file)
    previewUrlRef.current = url
    setTagPreview(url)
    setExtractError(null)
    setExtractSuccess(false)
    try {
      const compressed = await compressImageForUpload(file)
      const image = await fileToBase64(compressed)
      await runExtraction({ image, mimeType: 'image/jpeg' }, modelAtStart)
    } catch {
      setExtractError(
        'Could not prepare the photo for extraction. Try again or enter details manually.',
      )
    }
  }

  const handleScanChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    void handlePhotoFile(file)
    e.target.value = ''
  }

  const handleChooseChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    void handlePhotoFile(file)
    e.target.value = ''
  }

  const handleLookupModel = () => {
    const trimmed = modelNumber.trim()
    if (!trimmed) {
      setExtractError('Enter a model number to look up.')
      return
    }
    void runExtraction({ modelNumber: trimmed }, modelNumber)
  }

  const handleFormAction = (formData: FormData) => {
    if (submitLockRef.current) return

    const nextClientErrors: { type?: string; cost?: string } = {}
    if (machineType !== 'Washer' && machineType !== 'Dryer') {
      nextClientErrors.type =
        'This unit must be a Washer or Dryer to enter the bay workflow.'
    }
    const costTrimmed = cost.trim()
    if (costTrimmed && !COST_PATTERN.test(costTrimmed)) {
      nextClientErrors.cost =
        'Enter a valid cost (0 or a positive amount with up to 2 decimal places), or leave blank for unknown.'
    }
    if (Object.keys(nextClientErrors).length > 0) {
      setClientFieldErrors(nextClientErrors)
      return
    }
    setClientFieldErrors({})

    submitLockRef.current = true
    setSubmitLocked(true)
    formData.set('source', source)
    formData.set('cost', cost)
    formData.set('model_number', modelNumber)
    formData.set('type', machineType)

    const dimensions = buildDimensionsJson(
      dimensionWidth,
      dimensionDepth,
      dimensionHeight,
    )
    if (dimensions) {
      formData.set('dimensions', dimensions)
    }

    Object.entries(specValues).forEach(([key, value]) => {
      if (value) formData.set(key, value)
    })

    formAction(formData)
  }

  const identityVisible =
    entryMode === 'manual' ||
    tagPreview != null ||
    extractSuccess ||
    modelNumber.trim().length > 0

  return (
    <form action={handleFormAction} className="space-y-5">
      {state.error ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-300">
          {state.error}
        </div>
      ) : null}

      {showSuccessBanner && state.success && state.savedSummary ? (
        <div className="space-y-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/40 dark:text-emerald-300">
          <p>{state.success}</p>
          <p className="font-medium text-emerald-900 dark:text-emerald-100">
            {state.savedSummary.brand || '—'} · {state.savedSummary.type} ·{' '}
            {state.savedSummary.model_number || 'No model'}
          </p>
          <div className="flex flex-wrap gap-3 text-sm font-medium">
            <Link
              href="/dashboard/refurbishments"
              className="underline underline-offset-2"
            >
              Back to bays
            </Link>
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={resetIntakeForm}
            >
              Add another
            </button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="source">Source</Label>
          <Input
            id="source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="Auction, trade-in, etc."
          />
          <FieldError message={state.fieldErrors.source} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="cost">Cost</Label>
          <Input
            id="cost"
            type="text"
            inputMode="decimal"
            value={cost}
            onChange={(e) => {
              setCost(e.target.value)
              setClientFieldErrors((prev) => ({ ...prev, cost: undefined }))
            }}
            placeholder="Blank = unknown; 0 = free"
          />
          <FieldError message={clientFieldErrors.cost ?? state.fieldErrors.cost} />
        </div>
      </div>

      <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-700 dark:bg-zinc-900/50">
        <div className="space-y-3">
          <div>
            <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
              Identify the machine
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Scan or upload a model tag, or enter the model manually. Label
              photos are not saved to inventory. Retail price and publish status
              are set later.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => scanInputRef.current?.click()}
              disabled={isExtracting}
            >
              Scan label
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => chooseInputRef.current?.click()}
              disabled={isExtracting}
            >
              Choose photo
            </Button>
            <Button
              type="button"
              variant={entryMode === 'manual' ? 'default' : 'outline'}
              onClick={() => {
                setEntryMode('manual')
                setExtractError(null)
              }}
            >
              Enter model manually
            </Button>
          </div>

          <input
            ref={scanInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={handleScanChange}
          />
          <input
            ref={chooseInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={handleChooseChange}
          />

          {entryMode === 'manual' ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="grow space-y-2">
                <Label htmlFor="model_number_manual">Model number</Label>
                <Input
                  id="model_number_manual"
                  value={modelNumber}
                  onChange={(e) => {
                    setModelNumber(e.target.value)
                    setExtractError(null)
                    setExtractSuccess(false)
                  }}
                  placeholder="e.g. GTD42EASJWW"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={handleLookupModel}
                disabled={isExtracting || !modelNumber.trim()}
              >
                {isExtracting ? 'Looking up…' : 'Look up model'}
              </Button>
            </div>
          ) : null}

          {tagPreview ? (
            <div className="flex flex-wrap items-start gap-3">
              <div className="overflow-hidden rounded-md border border-zinc-200 dark:border-zinc-700">
                <Image
                  src={tagPreview}
                  alt="Label preview"
                  width={256}
                  height={128}
                  unoptimized
                  className="h-32 w-auto object-contain"
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  revokePreview()
                  setTagPreview(null)
                  if (scanInputRef.current) scanInputRef.current.value = ''
                  if (chooseInputRef.current) chooseInputRef.current.value = ''
                }}
              >
                Remove photo
              </Button>
            </div>
          ) : null}

          {isExtracting ? (
            <p className="text-sm text-muted-foreground">Reading label…</p>
          ) : null}
          {extractError ? (
            <p className="text-sm text-red-700 dark:text-red-300">{extractError}</p>
          ) : null}
          {extractSuccess ? (
            <p className="text-sm text-emerald-700 dark:text-emerald-300">
              Specs loaded — review type, brand, and model before saving.
            </p>
          ) : null}
        </div>
      </div>

      {identityVisible ? (
        <div className="space-y-4 rounded-lg border border-border p-4">
          <h2 className="text-sm font-semibold text-foreground">Machine identity</h2>

          <div className="space-y-2">
            <Label htmlFor="model_number">Model number</Label>
            <Input
              id="model_number"
              value={modelNumber}
              onChange={(e) => {
                setModelNumber(e.target.value)
                setExtractError(null)
              }}
              placeholder="Model from tag or manual entry"
            />
            <FieldError message={state.fieldErrors.model_number} />
          </div>

          <div className="space-y-2">
            <Label>Brand</Label>
            <Input
              value={specValues.brand}
              onChange={setSpecField('brand')}
              placeholder="Manufacturer"
            />
            <FieldError message={state.fieldErrors.brand} />
          </div>

          <div className="space-y-2">
            <span className="text-sm font-medium leading-none">Type</span>
            <div className="flex flex-wrap gap-2">
              {REFURBISHMENT_INTAKE_MACHINE_TYPES.map((type) => (
                <Button
                  key={type}
                  type="button"
                  variant={machineType === type ? 'default' : 'outline'}
                  className={cn('min-h-11 min-w-[5.5rem]')}
                  aria-pressed={machineType === type}
                  onClick={() => {
                    setMachineType(type)
                    setExtractedTypeLabel(null)
                    setClientFieldErrors((prev) => ({ ...prev, type: undefined }))
                  }}
                >
                  {type}
                </Button>
              ))}
            </div>
            {extractedTypeLabel ? (
              <p className="text-sm text-amber-800 dark:text-amber-200">
                Extracted type “{extractedTypeLabel}” has no matching bay. Choose
                Washer or Dryer.
              </p>
            ) : null}
            <FieldError
              message={clientFieldErrors.type ?? state.fieldErrors.type}
            />
          </div>
        </div>
      ) : null}

      <details
        className="rounded-lg border border-border p-4"
        open={hasAdvancedFieldErrors || undefined}
      >
        <summary className="cursor-pointer text-sm font-semibold text-foreground">
          Advanced specs
        </summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              value={specValues.title}
              onChange={setSpecField('title')}
              placeholder="Product title"
            />
            <FieldError message={state.fieldErrors.title} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="configuration">Configuration</Label>
            <Input
              id="configuration"
              value={specValues.configuration}
              onChange={setSpecField('configuration')}
              list="intake-configuration-options"
            />
            <datalist id="intake-configuration-options">
              <option value="Front Load" />
              <option value="Top Load" />
              <option value="Stacked Unit" />
              <option value="Standard" />
            </datalist>
            <FieldError message={state.fieldErrors.configuration} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="fuel">Fuel</Label>
            <Input
              id="fuel"
              value={specValues.fuel}
              onChange={setSpecField('fuel')}
              list="intake-fuel-options"
            />
            <datalist id="intake-fuel-options">
              <option value="Electric" />
              <option value="Gas" />
            </datalist>
            <FieldError message={state.fieldErrors.fuel} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="capacity">Capacity (cu. ft.)</Label>
            <Input
              id="capacity"
              value={specValues.capacity}
              onChange={setSpecField('capacity')}
            />
            <FieldError message={state.fieldErrors.capacity} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="age">Age (year)</Label>
            <Input
              id="age"
              value={specValues.age}
              onChange={setSpecField('age')}
            />
            {suggestedYear && !specValues.age ? (
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span>Suggested year: {suggestedYear}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setSpecValues((prev) => ({ ...prev, age: suggestedYear }))
                  }
                >
                  Use this year
                </Button>
              </div>
            ) : null}
            <FieldError message={state.fieldErrors.age} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="color">Color</Label>
            <Input
              id="color"
              value={specValues.color}
              onChange={setSpecField('color')}
            />
            <FieldError message={state.fieldErrors.color} />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label>Dimensions (inches)</Label>
            <div className="grid grid-cols-3 gap-2">
              <Input
                aria-label="Width in inches"
                placeholder="W"
                inputMode="decimal"
                value={dimensionWidth}
                onChange={(e) => setDimensionWidth(e.target.value)}
              />
              <Input
                aria-label="Depth in inches"
                placeholder="D"
                inputMode="decimal"
                value={dimensionDepth}
                onChange={(e) => setDimensionDepth(e.target.value)}
              />
              <Input
                aria-label="Height in inches"
                placeholder="H"
                inputMode="decimal"
                value={dimensionHeight}
                onChange={(e) => setDimensionHeight(e.target.value)}
              />
            </div>
            <FieldError message={state.fieldErrors.dimensions} />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="features">Features</Label>
            <Input
              id="features"
              value={specValues.features}
              onChange={setSpecField('features')}
              placeholder="Comma-separated"
            />
            <FieldError message={state.fieldErrors.features} />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="description_long">Description</Label>
            <Textarea
              id="description_long"
              value={specValues.description_long}
              onChange={setSpecField('description_long')}
              rows={4}
            />
            <FieldError message={state.fieldErrors.description_long} />
          </div>
        </div>
      </details>

      {!showSuccessBanner ? (
        <div className="flex justify-end">
          <SubmitButton disabled={submitLocked} />
        </div>
      ) : null}
    </form>
  )
}