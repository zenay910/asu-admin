'use client'

import Image from 'next/image'
import { useState } from 'react'
import Lightbox from 'yet-another-react-lightbox'
import Zoom from 'yet-another-react-lightbox/plugins/zoom'
import Counter from 'yet-another-react-lightbox/plugins/counter'
import 'yet-another-react-lightbox/styles.css'
import 'yet-another-react-lightbox/plugins/counter.css'

export type ApplianceGalleryImage = {
  id: string
  photo_url: string
}

export function PhotoViewer({ urls, index, alt, onClose }: {
  urls: string[]
  index: number
  alt: string
  onClose: () => void
}) {
  return (
    <Lightbox
      open
      close={onClose}
      index={index}
      slides={urls.map((src, i) => ({ src, alt: `${alt} photo ${i + 1}` }))}
      plugins={[Counter, Zoom]}
      carousel={{ finite: true, preload: 1 }}
      controller={{ closeOnPullDown: true, aria: true }}
      zoom={{ scrollToZoom: true, zoomInMultiplier: 1.5, maxZoomPixelRatio: 3, doubleClickMaxStops: 1 }}
      render={{
        buttonZoom: ({ zoom, minZoom, maxZoom, zoomIn, zoomOut, changeZoom, disabled }) => (
          <div className="flex items-center text-white">
            <button type="button" className="yarl__button min-h-11 min-w-11 text-2xl" aria-label="Zoom out"
              disabled={disabled || zoom <= minZoom} onClick={() => zoomOut()}>−</button>
            <button type="button" className="min-h-11 px-2 text-sm tabular-nums"
              aria-label="Reset zoom" title="Fit photo" onClick={() => changeZoom(1)}>
              {Math.round(zoom * 100)}% · Fit
            </button>
            <button type="button" className="yarl__button min-h-11 min-w-11 text-2xl" aria-label="Zoom in"
              disabled={disabled || zoom >= maxZoom} onClick={() => zoomIn()}>+</button>
          </div>
        ),
      }}
    />
  )
}

export function ApplianceImageGallery({ images, alt }: {
  images: ApplianceGalleryImage[]
  alt: string
}) {
  const [index, setIndex] = useState<number | null>(null)
  if (!images.length) return null

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {images.map((image, i) => (
          <button key={image.id} type="button" onClick={() => setIndex(i)}
            className="overflow-hidden rounded-md border bg-muted hover:shadow-md focus-visible:ring-2">
            <Image src={image.photo_url} alt={`${alt} photo ${i + 1}`}
              width={320} height={320} className="aspect-square w-full cursor-zoom-in object-cover" />
          </button>
        ))}
      </div>
      {index !== null && (
        <PhotoViewer urls={images.map(image => image.photo_url)} alt={alt}
          index={index} onClose={() => setIndex(null)} />
      )}
    </>
  )
}
