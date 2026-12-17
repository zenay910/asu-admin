'use client'

import { useCallback, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'
import type { RefurbishmentPartLine } from '@/lib/data/refurbishments'
import type { RefurbishmentApplianceSummary } from '@/lib/data/refurbishments'
import type { RefurbishmentReportFields } from '@/lib/operations/refurbishment-report'
import type { Bay } from '@/lib/types/refurbishment'
import { RefurbishmentReportForm } from './report-form'

type RepairModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  bay: Bay | null
  assignment: RefurbishmentApplianceSummary | null
  liveBayRefurbishmentId: string | null
  parts: RefurbishmentPartLine[]
  onCompleteSuccess: (payload: {
    applianceId: string
    brand: string
    modelNumber: string | null
    title: string
  }) => void
}

function reportFieldsFromRefurbishment(
  refurbishment: RefurbishmentApplianceSummary['refurbishment'],
): RefurbishmentReportFields {
  return {
    initial_symptoms: refurbishment.initial_symptoms,
    error_codes: refurbishment.error_codes,
    work_needed: refurbishment.work_needed,
    work_performed: refurbishment.work_performed,
    cleaning_status: refurbishment.cleaning_status,
    test_mode_used: refurbishment.test_mode_used,
    test_outcome: refurbishment.test_outcome,
    final_results: refurbishment.final_results,
    symptom_option_ids: refurbishment.symptom_option_ids,
    symptom_notes: refurbishment.symptom_notes,
    repair_option_ids: refurbishment.repair_option_ids,
    repair_notes: refurbishment.repair_notes,
    test_method_option_ids: refurbishment.test_method_option_ids,
    test_method_notes: refurbishment.test_method_notes,
  }
}

export default function RepairModal({
  open,
  onOpenChange,
  bay,
  assignment,
  liveBayRefurbishmentId,
  parts,
  onCompleteSuccess,
}: RepairModalProps) {
  const [dirty, setDirty] = useState(false)

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next && dirty) {
        const leave = window.confirm(
          'You have unsaved report changes. Close without saving?',
        )
        if (!leave) return
      }
      if (!next) {
        setDirty(false)
      }
      onOpenChange(next)
    },
    [dirty, onOpenChange],
  )

  if (!assignment || !bay) {
    return null
  }

  const refurbishment = assignment.refurbishment
  const machineType: 'Washer' | 'Dryer' =
    assignment.appliance.type === 'Dryer' ? 'Dryer' : 'Washer'

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="fixed inset-0 left-0 top-0 flex h-[100dvh] max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 p-0 sm:rounded-none"
        onEscapeKeyDown={(e) => {
          if (dirty) {
            e.preventDefault()
            handleOpenChange(false)
          }
        }}
        onInteractOutside={(e) => {
          if (dirty) {
            e.preventDefault()
            handleOpenChange(false)
          }
        }}
      >
        <DialogTitle className="sr-only">
          Refurbishment report — {bay.name}
        </DialogTitle>
        <RefurbishmentReportForm
          key={refurbishment.id}
          refurbishmentId={refurbishment.id}
          expectedBayId={bay.id}
          bayName={bay.name}
          brand={assignment.appliance.brand}
          modelNumber={assignment.appliance.model_number || null}
          machineType={machineType}
          serverFields={reportFieldsFromRefurbishment(refurbishment)}
          serverUpdatedAt={refurbishment.updated_at}
          liveBayRefurbishmentId={liveBayRefurbishmentId}
          parts={parts}
          onDirtyChange={setDirty}
          onCompleteSuccess={(payload) => {
            setDirty(false)
            onCompleteSuccess(payload)
            onOpenChange(false)
          }}
          applianceTitle={assignment.appliance.title}
        />
      </DialogContent>
    </Dialog>
  )
}