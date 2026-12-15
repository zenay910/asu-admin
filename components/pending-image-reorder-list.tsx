'use client'

import Image from 'next/image'
import { useEffect, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

function makeCover(files: File[], index: number): File[] {
  if (index <= 0 || index >= files.length) return files
  const next = [...files]
  const [item] = next.splice(index, 1)
  next.unshift(item)
  return next
}

function moveFile(files: File[], index: number, direction: -1 | 1): File[] {
  const target = index + direction
  if (target < 0 || target >= files.length) return files
  const next = [...files]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

function removeAt(files: File[], index: number): File[] {
  return files.filter((_, i) => i !== index)
}

function fileKey(file: File, index: number): string {
  return `${file.name}-${file.size}-${file.lastModified}-${index}`
}

type PendingImageReorderListProps = {
  files: File[]
  onChange: (files: File[]) => void
  onClearAll: () => void
  className?: string
}

export function PendingImageReorderList({
  files,
  onChange,
  onClearAll,
  className,
}: PendingImageReorderListProps) {
  const previewUrls = useMemo(
    () => files.map((file) => URL.createObjectURL(file)),
    [files],
  )

  useEffect(() => {
    return () => {
      previewUrls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [previewUrls])

  if (files.length === 0) return null

  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-foreground">
          Selected images ({files.length}). First photo is the inventory list
          cover.
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={onClearAll}>
          Clear images
        </Button>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {files.map((file, index) => (
          <li
            key={fileKey(file, index)}
            className={cn(
              'flex gap-3 rounded-md border border-border bg-card p-2',
              index === 0 && 'ring-1 ring-primary/40',
            )}
          >
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-md border border-border bg-muted">
              <Image
                src={previewUrls[index]}
                alt={file.name}
                width={80}
                height={80}
                unoptimized
                className="h-full w-full object-cover"
              />
              {index === 0 ? (
                <span className="absolute bottom-0 left-0 right-0 bg-primary/90 px-1 py-0.5 text-center text-[10px] font-medium text-primary-foreground">
                  Cover
                </span>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
              <p className="truncate text-xs text-muted-foreground" title={file.name}>
                {file.name}
              </p>
              <div className="flex flex-wrap gap-1">
                {index > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => onChange(makeCover(files, index))}
                  >
                    Make cover
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={index === 0}
                  onClick={() => onChange(moveFile(files, index, -1))}
                >
                  Up
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={index === files.length - 1}
                  onClick={() => onChange(moveFile(files, index, 1))}
                >
                  Down
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => onChange(removeAt(files, index))}
                >
                  Remove
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}