'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  completeRefurbishment,
  saveRefurbishmentProgress,
} from '@/app/dashboard/refurbishments/actions'
import { ConsumePartForRefurbishmentDialog } from '@/components/consume-part-for-refurbishment-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { RefurbishmentPartLine } from '@/lib/data/refurbishments'
import {
  CLEANING_STATUS_LABELS,
  REFURBISHMENT_CLEANING_STATUSES,
  REFURBISHMENT_TEST_OUTCOMES,
  REPAIR_WORK_PRESETS,
  adoptLegacyCleaningNote,
  isCanonicalCleaningStatus,
  parseSelectableField,
  catalogIdsForLabels,
  serializeSelectableField,
  symptomPresetsFor,
  testMethodPresetsFor,
  toggleRepairWorkPreset,
  toggleSymptomPreset,
  toggleTestMethodPreset,
  type RefurbishmentCleaningStatus,
  type RefurbishmentReportFields,
} from '@/lib/operations/refurbishment-report'
import type {
  MachineType,
  RefurbishmentTestOutcome,
} from '@/lib/types/refurbishment'
import { cn } from '@/lib/utils'

const TEST_OUTCOME_LABELS: Record<RefurbishmentTestOutcome, string> = {
  passed: 'Passed',
  failed: 'Failed',
  not_tested: 'Not tested',
}

function fieldsFromRow(
  row: RefurbishmentReportFields,
): RefurbishmentReportFields {
  return {
    initial_symptoms: row.initial_symptoms,
    error_codes: row.error_codes,
    work_needed: row.work_needed,
    work_performed: row.work_performed,
    cleaning_status: row.cleaning_status,
    test_mode_used: row.test_mode_used,
    test_outcome: row.test_outcome,
    final_results: row.final_results,
    symptom_option_ids: row.symptom_option_ids ?? null,
    symptom_notes: row.symptom_notes ?? null,
    repair_option_ids: row.repair_option_ids ?? null,
    repair_notes: row.repair_notes ?? null,
    test_method_option_ids: row.test_method_option_ids ?? null,
    test_method_notes: row.test_method_notes ?? null,
  }
}

function reportFieldsEqual(
  a: RefurbishmentReportFields,
  b: RefurbishmentReportFields,
): boolean {
  const keys: (keyof RefurbishmentReportFields)[] = [
    'initial_symptoms',
    'error_codes',
    'work_needed',
    'work_performed',
    'cleaning_status',
    'test_mode_used',
    'test_outcome',
    'final_results',
    'symptom_option_ids',
    'symptom_notes',
    'repair_option_ids',
    'repair_notes',
    'test_method_option_ids',
    'test_method_notes',
  ]
  return keys.every((key) => {
    const left = a[key] ?? null
    const right = b[key] ?? null
    if (Array.isArray(left) || Array.isArray(right)) {
      return JSON.stringify(left ?? []) === JSON.stringify(right ?? [])
    }
    return left === right
  })
}

type ReportBaseline = {
  fields: RefurbishmentReportFields
  updatedAt: string | null
}

export type RefurbishmentReportFormProps = {
  refurbishmentId: string
  expectedBayId: string
  bayName: string
  brand: string
  modelNumber: string | null
  machineType: MachineType | ''
  serverFields: RefurbishmentReportFields
  serverUpdatedAt: string | null
  liveBayRefurbishmentId: string | null
  parts: RefurbishmentPartLine[]
  onDirtyChange?: (dirty: boolean) => void
  onCompleteSuccess: (payload: {
    applianceId: string
    brand: string
    modelNumber: string | null
    title: string
  }) => void
  applianceTitle: string
}

function PresetToggle({
  label,
  selected,
  onToggle,
  disabled,
}: {
  label: string
  selected: boolean
  onToggle: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        'min-h-11 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        selected
          ? 'border-primary bg-primary/15 text-primary'
          : 'border-muted bg-background text-foreground hover:bg-accent/50',
        disabled && 'pointer-events-none opacity-50',
      )}
    >
      {label}
    </button>
  )
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-base font-semibold tracking-tight text-foreground">
      {children}
    </h3>
  )
}

export function RefurbishmentReportForm({
  refurbishmentId,
  expectedBayId,
  bayName,
  brand,
  modelNumber,
  machineType,
  serverFields,
  serverUpdatedAt,
  liveBayRefurbishmentId,
  parts,
  onDirtyChange,
  onCompleteSuccess,
  applianceTitle,
}: RefurbishmentReportFormProps) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [actionKind, setActionKind] = useState<'save' | 'complete' | null>(null)
  const [baseline, setBaseline] = useState<ReportBaseline>(() => ({
    fields: fieldsFromRow(serverFields),
    updatedAt: serverUpdatedAt,
  }))
  const [draft, setDraft] = useState<RefurbishmentReportFields>(() =>
    fieldsFromRow(serverFields),
  )
  const [syncedServerUpdatedAt, setSyncedServerUpdatedAt] = useState(
    serverUpdatedAt,
  )
  const [versionConflict, setVersionConflict] = useState(false)
  const [completeReasons, setCompleteReasons] = useState<string[]>([])
  const [saveError, setSaveError] = useState<string | null>(null)

  const assignmentMismatch =
    liveBayRefurbishmentId != null &&
    liveBayRefurbishmentId !== refurbishmentId

  if (serverUpdatedAt !== syncedServerUpdatedAt) {
    if (reportFieldsEqual(draft, baseline.fields)) {
      const nextFields = fieldsFromRow(serverFields)
      setSyncedServerUpdatedAt(serverUpdatedAt)
      setBaseline({ fields: nextFields, updatedAt: serverUpdatedAt })
      setDraft(nextFields)
      setVersionConflict(false)
    } else {
      setSyncedServerUpdatedAt(serverUpdatedAt)
      setVersionConflict(true)
    }
  }

  const [legacyCleaningNote] = useState(() => {
    const initial = serverFields.cleaning_status
    if (initial == null || isCanonicalCleaningStatus(initial)) return null
    return initial
  })

  const symptomPresets = useMemo(
    () => symptomPresetsFor(machineType),
    [machineType],
  )
  const testPresets = useMemo(
    () => testMethodPresetsFor(machineType),
    [machineType],
  )

  const dirty = !reportFieldsEqual(draft, baseline.fields)
  const savedLabel = dirty ? 'Unsaved changes' : 'Saved'

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  const symptomParsed = parseSelectableField(
    draft.initial_symptoms,
    symptomPresets,
  )
  const repairParsed = parseSelectableField(
    draft.work_performed,
    REPAIR_WORK_PRESETS,
  )
  const testParsed = parseSelectableField(draft.test_mode_used, testPresets)

  const cleaningSelection = isCanonicalCleaningStatus(draft.cleaning_status)
    ? draft.cleaning_status
    : null

  const actionInput = {
    refurbishmentId,
    expectedBayId,
    expectedUpdatedAt: baseline.updatedAt,
    fields: draft,
  }

  const handleSave = () => {
    setActionKind('save')
    setSaveError(null)
    setCompleteReasons([])
    startTransition(async () => {
      const result = await saveRefurbishmentProgress(actionInput)
      // #region agent log
      fetch('http://127.0.0.1:7657/ingest/16e57652-f765-46df-bd85-42a63c80c7c8', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Debug-Session-Id': 'fcb97f',
        },
        body: JSON.stringify({
          sessionId: 'fcb97f',
          runId: 'pre-fix',
          hypothesisId: 'H5',
          location: 'app/dashboard/refurbishments/report-form.tsx:handleSave',
          message: 'saveRefurbishmentProgress result',
          data: {
            success: result.success,
            conflict:
              !result.success && 'conflict' in result
                ? result.conflict
                : null,
            error:
              !result.success && 'error' in result ? result.error : null,
          },
          timestamp: Date.now(),
        }),
      }).catch(() => {})
      // #endregion
      setActionKind(null)
      if (!result.success) {
        if ('conflict' in result && result.conflict) {
          setVersionConflict(true)
          toast.error('Save conflict — reload or keep editing your draft.')
          return
        }
        const message =
          'error' in result ? result.error : 'Could not save progress.'
        setSaveError(message)
        toast.error(message)
        return
      }
      const nextFields = fieldsFromRow({
        initial_symptoms: result.refurbishment.initial_symptoms,
        error_codes: result.refurbishment.error_codes,
        work_needed: result.refurbishment.work_needed,
        work_performed: result.refurbishment.work_performed,
        cleaning_status: result.refurbishment.cleaning_status,
        test_mode_used: result.refurbishment.test_mode_used,
        test_outcome: result.refurbishment.test_outcome,
        final_results: result.refurbishment.final_results,
        symptom_option_ids: result.refurbishment.symptom_option_ids,
        symptom_notes: result.refurbishment.symptom_notes,
        repair_option_ids: result.refurbishment.repair_option_ids,
        repair_notes: result.refurbishment.repair_notes,
        test_method_option_ids: result.refurbishment.test_method_option_ids,
        test_method_notes: result.refurbishment.test_method_notes,
      })
      setBaseline({
        fields: nextFields,
        updatedAt: result.updatedAt,
      })
      setDraft(nextFields)
      setSyncedServerUpdatedAt(result.updatedAt)
      setVersionConflict(false)
      toast.success('Progress saved.')
      router.refresh()
    })
  }

  const handleComplete = () => {
    setActionKind('complete')
    setSaveError(null)
    setCompleteReasons([])
    startTransition(async () => {
      const result = await completeRefurbishment(actionInput)
      setActionKind(null)
      if (!result.success) {
        if ('validationReasons' in result) {
          setCompleteReasons(result.validationReasons)
          return
        }
        toast.error(result.error)
        if (result.uncertain) {
          setVersionConflict(true)
        }
        return
      }
      toast.success('Refurbishment completed.')
      onCompleteSuccess({
        applianceId: result.applianceId,
        brand,
        modelNumber,
        title: applianceTitle,
      })
      router.refresh()
    })
  }

  const buttonsDisabled = pending

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            {bayName} · {brand}
            {modelNumber ? ` · ${modelNumber}` : ''}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold text-foreground">
              {applianceTitle || 'Untitled unit'}
            </h2>
            <span
              className={cn(
                'text-sm font-medium',
                dirty ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground',
              )}
            >
              {savedLabel}
            </span>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-6 sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-8">
          {assignmentMismatch ? (
            <p
              role="status"
              className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
            >
              This bay now has a different machine. Your draft for this unit
              stays on screen until you close it.
            </p>
          ) : null}
          {versionConflict ? (
            <p
              role="status"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              The server copy changed while you were editing. Your draft was kept.
              Save again only after you reconcile, or close and reopen.
            </p>
          ) : null}
          {saveError ? (
            <p role="alert" className="text-sm text-destructive">
              {saveError}
            </p>
          ) : null}

          <section className="space-y-4">
            <SectionHeading>Diagnosis</SectionHeading>
            <div className="space-y-2">
              <Label>Symptoms</Label>
              <div className="flex flex-wrap gap-2">
                {symptomPresets.map((preset) => (
                  <PresetToggle
                    key={preset}
                    label={preset}
                    selected={symptomParsed.selectedPresets.includes(preset)}
                    disabled={buttonsDisabled}
                    onToggle={() => {
                      const next = toggleSymptomPreset(
                        symptomParsed.selectedPresets,
                        preset,
                        machineType === 'Dryer' ? 'Dryer' : 'Washer',
                      )
                      setDraft((d) => ({
                        ...d,
                        symptom_option_ids: catalogIdsForLabels(next),
                        symptom_notes: symptomParsed.customLines.join('\n') || null,
                        initial_symptoms: serializeSelectableField(
                          next,
                          symptomParsed.customLines,
                          symptomPresets,
                        ),
                      }))
                    }}
                  />
                ))}
              </div>
              <Textarea
                rows={3}
                placeholder="Additional symptom notes (one line per note)"
                value={symptomParsed.customLines.join('\n')}
                disabled={buttonsDisabled}
                onChange={(e) => {
                  const lines = e.target.value.split('\n')
                  setDraft((d) => ({
                    ...d,
                    symptom_option_ids:
                      d.symptom_option_ids ??
                      catalogIdsForLabels(symptomParsed.selectedPresets),
                    symptom_notes: lines.join('\n').trim() ? lines.join('\n') : null,
                    initial_symptoms: serializeSelectableField(
                      symptomParsed.selectedPresets,
                      lines,
                      symptomPresets,
                    ),
                  }))
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="error_codes">Error codes</Label>
              <Input
                id="error_codes"
                value={draft.error_codes ?? ''}
                disabled={buttonsDisabled}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    error_codes: e.target.value.trim() || null,
                  }))
                }
              />
            </div>
          </section>

          <section className="space-y-4">
            <SectionHeading>Repair</SectionHeading>
            <div className="space-y-2">
              <Label htmlFor="work_needed">Work needed</Label>
              <Textarea
                id="work_needed"
                rows={2}
                value={draft.work_needed ?? ''}
                disabled={buttonsDisabled}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    work_needed: e.target.value.trim() || null,
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Work performed</Label>
              <div className="flex flex-wrap gap-2">
                {REPAIR_WORK_PRESETS.map((preset) => (
                  <PresetToggle
                    key={preset}
                    label={preset}
                    selected={repairParsed.selectedPresets.includes(preset)}
                    disabled={buttonsDisabled}
                    onToggle={() => {
                      const next = toggleRepairWorkPreset(
                        repairParsed.selectedPresets,
                        preset,
                      )
                      setDraft((d) => ({
                        ...d,
                        repair_option_ids: catalogIdsForLabels(next),
                        repair_notes: repairParsed.customLines.join('\n') || null,
                        work_performed: serializeSelectableField(
                          next,
                          repairParsed.customLines,
                          REPAIR_WORK_PRESETS,
                        ),
                      }))
                    }}
                  />
                ))}
              </div>
              <Textarea
                rows={3}
                placeholder="Additional repair notes"
                value={repairParsed.customLines.join('\n')}
                disabled={buttonsDisabled}
                onChange={(e) => {
                  const lines = e.target.value.split('\n')
                  setDraft((d) => ({
                    ...d,
                    repair_option_ids:
                      d.repair_option_ids ??
                      catalogIdsForLabels(repairParsed.selectedPresets),
                    repair_notes: lines.join('\n').trim() ? lines.join('\n') : null,
                    work_performed: serializeSelectableField(
                      repairParsed.selectedPresets,
                      lines,
                      REPAIR_WORK_PRESETS,
                    ),
                  }))
                }}
              />
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Parts used</Label>
                <ConsumePartForRefurbishmentDialog
                  refurbishmentId={refurbishmentId}
                  expectedBayId={expectedBayId}
                />
              </div>
              {parts.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No parts recorded yet.
                </p>
              ) : (
                <ul className="divide-y rounded-md border text-sm">
                  {parts.map((line) => (
                    <li
                      key={line.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <span>
                        {line.part_number} — {line.part_name}
                      </span>
                      <span className="text-muted-foreground">
                        ×{line.quantity}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="space-y-2">
              <Label>Cleaning</Label>
              {legacyCleaningNote && !cleaningSelection ? (
                <p className="text-sm text-muted-foreground">
                  Previous note: {legacyCleaningNote}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {REFURBISHMENT_CLEANING_STATUSES.map((status) => (
                  <PresetToggle
                    key={status}
                    label={CLEANING_STATUS_LABELS[status]}
                    selected={cleaningSelection === status}
                    disabled={buttonsDisabled}
                    onToggle={() => {
                      const next = status as RefurbishmentCleaningStatus
                      setDraft((d) => {
                        if (cleaningSelection === next) {
                          return { ...d, cleaning_status: null }
                        }
                        return {
                          ...d,
                          cleaning_status: next,
                          work_performed: adoptLegacyCleaningNote(
                            d.work_performed,
                            legacyCleaningNote ?? d.cleaning_status,
                            next,
                          ),
                        }
                      })
                    }}
                  />
                ))}
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <SectionHeading>Testing</SectionHeading>
            <div className="space-y-2">
              <Label>Test method</Label>
              <div className="flex flex-wrap gap-2">
                {testPresets.map((preset) => (
                  <PresetToggle
                    key={preset}
                    label={preset}
                    selected={testParsed.selectedPresets.includes(preset)}
                    disabled={buttonsDisabled}
                    onToggle={() => {
                      const mt =
                        machineType === 'Dryer' ? 'Dryer' : 'Washer'
                      const next = toggleTestMethodPreset(
                        testParsed.selectedPresets,
                        preset,
                        mt,
                      )
                      setDraft((d) => ({
                        ...d,
                        test_method_option_ids: catalogIdsForLabels(next),
                        test_method_notes: testParsed.customLines.join('\n') || null,
                        test_mode_used: serializeSelectableField(
                          next,
                          testParsed.customLines,
                          testPresets,
                        ),
                      }))
                    }}
                  />
                ))}
              </div>
              <Textarea
                rows={2}
                placeholder="Additional test notes"
                value={testParsed.customLines.join('\n')}
                disabled={buttonsDisabled}
                onChange={(e) => {
                  const lines = e.target.value.split('\n')
                  setDraft((d) => ({
                    ...d,
                    test_method_option_ids:
                      d.test_method_option_ids ??
                      catalogIdsForLabels(testParsed.selectedPresets),
                    test_method_notes: lines.join('\n').trim() ? lines.join('\n') : null,
                    test_mode_used: serializeSelectableField(
                      testParsed.selectedPresets,
                      lines,
                      testPresets,
                    ),
                  }))
                }}
              />
            </div>
            <div className="space-y-2">
              <Label>Test result</Label>
              <div className="flex flex-wrap gap-2">
                {REFURBISHMENT_TEST_OUTCOMES.map((outcome) => (
                  <PresetToggle
                    key={outcome}
                    label={TEST_OUTCOME_LABELS[outcome]}
                    selected={draft.test_outcome === outcome}
                    disabled={buttonsDisabled}
                    onToggle={() =>
                      setDraft((d) => ({ ...d, test_outcome: outcome }))
                    }
                  />
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="final_results">Final results</Label>
              <Textarea
                id="final_results"
                rows={3}
                value={draft.final_results ?? ''}
                disabled={buttonsDisabled}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    final_results: e.target.value.trim() || null,
                  }))
                }
              />
            </div>
          </section>
        </div>
      </div>

      <div
        className="sticky bottom-0 border-t bg-background px-4 pt-4 sm:px-6"
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
          {completeReasons.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
              {completeReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 flex-1 sm:flex-none"
              disabled={buttonsDisabled}
              onClick={handleSave}
            >
              {pending && actionKind === 'save' ? 'Saving…' : 'Save progress'}
            </Button>
            <Button
              type="button"
              className="min-h-11 flex-1 bg-[#1A1E3F] text-white hover:bg-[#30365c] sm:flex-none"
              disabled={buttonsDisabled}
              onClick={handleComplete}
            >
              {pending && actionKind === 'complete'
                ? 'Completing…'
                : 'Complete refurbishment'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}