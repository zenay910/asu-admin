'use client'

import Image from 'next/image'
import { useEffect, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type ApplianceImageSequenceItem =
  | { kind: 'existing'; id: string; url: string }
  | { kind: 'new'; file: File }

function makeCover(
  items: ApplianceImageSequenceItem[],
  index: number,
): ApplianceImageSequenceItem[] {
  if (index <= 0 || index >= items.length) return items
  const next = [...items]
  const [item] = next.splice(index, 1)
  next.unshift(item)
  return next
}

function moveItem(
  items: ApplianceImageSequenceItem[],
  index: number,
  direction: -1 | 1,
): ApplianceImageSequenceItem[] {
  const target = index + direction
  if (target < 0 || target >= items.length) return items
  const next = [...items]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

function removeAt(
  items: ApplianceImageSequenceItem[],
  index: number,
): ApplianceImageSequenceItem[] {
  return items.filter((_, i) => i !== index)
}

function itemKey(item: ApplianceImageSequenceItem, index: number): string {
  if (item.kind === 'existing') return `existing-${item.id}`
  return `new-${item.file.name}-${item.file.size}-${item.file.lastModified}-${index}`
}

type ApplianceImageSequenceEditorProps = {
  items: ApplianceImageSequenceItem[]
  onChange: (items: ApplianceImageSequenceItem[]) => void
  onRemoveExisting?: (id: string) => void
  removingImageId?: string | null
  className?: string
}

export function ApplianceImageSequenceEditor({
  items,
  onChange,
  onRemoveExisting,
  removingImageId,
  className,
}: ApplianceImageSequenceEditorProps) {
  const newPreviewUrls = useMemo(() => {
    const map = new Map<number, string>()
    items.forEach((item, index) => {
      if (item.kind === 'new') {
        map.set(index, URL.createObjectURL(item.file))
      }
    })
    return map
  }, [items])

  useEffect(() => {
    return () => {
      newPreviewUrls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [newPreviewUrls])

  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No images yet. Add photos below.
      </p>
    )
  }

  return (
    <ul className={cn('grid grid-cols-1 gap-3 sm:grid-cols-2', className)}>
      {items.map((item, index) => {
        const previewSrc =
          item.kind === 'existing' ? item.url : newPreviewUrls.get(index)
        const label =
          item.kind === 'existing'
            ? 'Saved photo'
            : item.file.name
        const isRemoving = item.kind === 'existing' && removingImageId === item.id

        return (
          <li
            key={itemKey(item, index)}
            className={cn(
              'flex gap-3 rounded-md border border-border bg-card p-2',
              index === 0 && 'ring-1 ring-primary/40',
            )}
          >
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-md border border-border bg-muted">
              {previewSrc ? (
                <Image
                  src={previewSrc}
                  alt={label}
                  width={80}
                  height={80}
                  unoptimized
                  className="h-full w-full object-cover"
                />
              ) : null}
              {index === 0 ? (
                <span className="absolute bottom-0 left-0 right-0 bg-primary/90 px-1 py-0.5 text-center text-[10px] font-medium text-primary-foreground">
                  Cover
                </span>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
              <p className="truncate text-xs text-muted-foreground" title={label}>
                {label}
                {item.kind === 'new' ? (
                  <span className="text-foreground"> · pending upload</span>
                ) : null}
              </p>
              <div className="flex flex-wrap gap-1">
                {index > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={isRemoving}
                    onClick={() => onChange(makeCover(items, index))}
                  >
                    Make cover
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={index === 0 || isRemoving}
                  onClick={() => onChange(moveItem(items, index, -1))}
                >
                  Up
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={index === items.length - 1 || isRemoving}
                  onClick={() => onChange(moveItem(items, index, 1))}
                >
                  Down
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={isRemoving}
                  onClick={() => {
                    if (item.kind === 'existing' && onRemoveExisting) {
                      onRemoveExisting(item.id)
                      return
                    }
                    onChange(removeAt(items, index))
                  }}
                >
                  {isRemoving ? 'Removing…' : 'Remove'}
                </Button>
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}