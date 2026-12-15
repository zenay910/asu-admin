'use client'

import Image from 'next/image'
import { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

export type ApplianceGalleryImage = {
  id: string
  photo_url: string
}

type ApplianceImageGalleryProps = {
  images: ApplianceGalleryImage[]
  alt: string
}

export function ApplianceImageGallery({
  images,
  alt,
}: ApplianceImageGalleryProps) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [zoomed, setZoomed] = useState(false)

  const active = images[activeIndex]

  const resetZoom = useCallback(() => {
    setZoomed(false)
  }, [])

  const openAt = (index: number) => {
    setActiveIndex(index)
    setZoomed(false)
    setOpen(true)
  }

  const goPrev = () => {
    setActiveIndex((current) => Math.max(0, current - 1))
    resetZoom()
  }

  const goNext = () => {
    setActiveIndex((current) => Math.min(images.length - 1, current + 1))
    resetZoom()
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setZoomed(false)
    }
  }

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        setActiveIndex((current) => Math.max(0, current - 1))
        resetZoom()
      }
      if (event.key === 'ArrowRight') {
        setActiveIndex((current) =>
          Math.min(images.length - 1, current + 1),
        )
        resetZoom()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, images.length, resetZoom])

  if (images.length === 0) {
    return <p className="text-sm text-muted-foreground">—</p>
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {images.map((image, index) => (
          <button
            key={image.id}
            type="button"
            onClick={() => openAt(index)}
            className="block overflow-hidden rounded-md border border-border bg-muted text-left transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Image
              src={image.photo_url}
              alt={`${alt} photo ${index + 1}`}
              width={320}
              height={320}
              className="aspect-square w-full cursor-zoom-in object-cover"
            />
          </button>
        ))}
      </div>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          className="flex max-h-[min(92dvh,100%)] w-[calc(100%-1rem)] max-w-5xl flex-col gap-3 p-4 sm:p-6"
          aria-describedby={undefined}
        >
          <DialogHeader className="shrink-0 space-y-1 pr-8 text-left">
            <DialogTitle className="text-base font-medium">
              Photo {activeIndex + 1} of {images.length}
            </DialogTitle>
          </DialogHeader>

          <div
            className={cn(
              'relative min-h-[40dvh] flex-1 rounded-md border border-border bg-muted/40',
              zoomed
                ? 'max-h-[min(70dvh,100%)] overflow-auto'
                : 'flex items-center justify-center overflow-hidden',
            )}
          >
            {active ? (
              <button
                type="button"
                className={cn(
                  'block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  zoomed
                    ? 'min-w-full min-h-full cursor-zoom-out p-2'
                    : 'h-full w-full cursor-zoom-in p-2',
                )}
                onClick={() => setZoomed((value) => !value)}
                aria-label={zoomed ? 'Zoom out to fit' : 'Zoom in to 200%'}
              >
                <Image
                  src={active.photo_url}
                  alt={`${alt} full size`}
                  width={1600}
                  height={1600}
                  unoptimized
                  className={cn(
                    'mx-auto object-contain',
                    zoomed
                      ? 'min-h-[140%] min-w-[200%] max-w-none'
                      : 'max-h-[min(65dvh,100%)] w-auto max-w-full',
                  )}
                />
              </button>
            ) : null}
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={activeIndex === 0}
                onClick={goPrev}
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={activeIndex >= images.length - 1}
                onClick={goNext}
              >
                Next
                <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setZoomed((value) => !value)}
            >
              {zoomed ? (
                <>
                  <ZoomOut className="mr-1 h-4 w-4" />
                  Fit
                </>
              ) : (
                <>
                  <ZoomIn className="mr-1 h-4 w-4" />
                  200% zoom
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}