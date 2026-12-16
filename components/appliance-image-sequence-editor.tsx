'use client'

import Image from 'next/image'
import { useEffect, useId, useRef, useState } from 'react'
import {
  closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor,
  useSensor, useSensors,
} from '@dnd-kit/core'
import {
  arrayMove, rectSortingStrategy, SortableContext,
  sortableKeyboardCoordinates, useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Ellipsis, ImagePlus, Undo2 } from 'lucide-react'
import { PhotoViewer } from '@/components/appliance-image-gallery'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export type ApplianceImageSequenceItem =
  | { kind: 'existing'; id: string; url: string }
  | { kind: 'new'; id: string; file: File; url: string }

type Item = ApplianceImageSequenceItem

function PhotoTile({ item, index, count, preview, move, remove, disabled }: {
  item: Item
  index: number
  count: number
  preview: () => void
  move: (to: number) => void
  remove: () => void
  disabled: boolean
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id, disabled })
  const number = index + 1
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('relative aspect-square min-w-0 rounded-lg bg-muted', isDragging && 'z-20 shadow-xl')}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
        aria-label={`Preview or reorder photo ${number}`} disabled={disabled}
        onClick={preview} onContextMenu={event => event.preventDefault()}
        className={cn('absolute inset-0 w-full cursor-grab select-none overflow-hidden rounded-lg border focus-visible:ring-2',
          isDragging && 'scale-[1.04] cursor-grabbing ring-2 ring-white')}>
        <Image src={item.url} alt="" draggable={false} fill sizes="(max-width: 640px) 45vw, 180px"
          unoptimized={item.kind === 'new'} className="pointer-events-none object-cover" />
        <span className="absolute bottom-2 left-2 rounded-md bg-black/70 px-2 py-1 text-xs font-medium text-white">
          {index === 0 ? 'Cover' : number}
        </span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`Photo ${number} options`} disabled={disabled}
            className="absolute right-2 top-2 grid size-10 place-items-center rounded-full bg-black/65 text-white hover:bg-black/85">
            <Ellipsis size={19} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40 [&_[role=menuitem]]:min-h-10">
          {index > 0 && <DropdownMenuItem onSelect={() => move(0)}>Make cover</DropdownMenuItem>}
          <DropdownMenuItem disabled={!index} onSelect={() => move(index - 1)}>Move earlier</DropdownMenuItem>
          <DropdownMenuItem disabled={number === count} onSelect={() => move(index + 1)}>Move later</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-[#B02030] dark:text-red-400" onSelect={remove}>Remove photo</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function ApplianceImageSequenceEditor({ items, onChange, disabled = false }: {
  items: Item[]
  onChange: (items: Item[]) => void
  disabled?: boolean
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<number | null>(null)
  const [undo, setUndo] = useState<{ before: Item[]; after: Item[] } | null>(null)
  const localUrls = useRef(new Set<string>())
  useEffect(() => {
    const urls = localUrls.current
    return () => urls.forEach(url => URL.revokeObjectURL(url))
  }, [])
  useEffect(() => {
    const retained = new Set(items.map(item => item.url))
    if (undo?.after === items) undo.before.forEach(item => retained.add(item.url))
    localUrls.current.forEach(url => {
      if (!retained.has(url)) {
        URL.revokeObjectURL(url)
        localUrls.current.delete(url)
      }
    })
  }, [items, undo])
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 230, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  function change(after: Item[]) {
    if (disabled) return
    setUndo({ before: items, after })
    onChange(after)
  }
  function move(from: number, to: number) {
    if (from >= 0 && to >= 0 && to < items.length && from !== to) change(arrayMove(items, from, to))
  }

  return (
    <section aria-label="Photos" className="space-y-3">
      <div className="flex min-h-9 items-center justify-between">
        <h3 className="text-sm font-medium">Photos ({items.length})</h3>
        {undo && undo.after === items && (
          <button type="button" disabled={disabled} className="flex items-center gap-1 p-2 text-sm"
            onClick={() => { onChange(undo.before); setUndo(null) }}>
            <Undo2 size={15} /> Undo
          </button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        First photo is the cover. Drag to reorder, or press and hold on mobile. Tap a photo to enlarge.
      </p>
      <DndContext id={id} sensors={sensors} collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (over) move(items.findIndex(i => i.id === active.id), items.findIndex(i => i.id === over.id))
        }}>
        <SortableContext items={items} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-2 gap-3 min-[480px]:grid-cols-3 sm:grid-cols-4">
            {items.map((item, index) => (
              <PhotoTile key={item.id} item={item} index={index} count={items.length} disabled={disabled}
                preview={() => setPreview(index)} move={to => move(index, to)}
                remove={() => change(items.filter(i => i.id !== item.id))} />
            ))}
            <button type="button" disabled={disabled} onClick={() => input.current?.click()}
              className="flex aspect-square flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <ImagePlus /> Add photos
            </button>
          </div>
        </SortableContext>
      </DndContext>
      <input hidden ref={input} type="file" accept="image/*" multiple disabled={disabled}
        onChange={event => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) change([...items, ...files.map(file => {
            const url = URL.createObjectURL(file)
            localUrls.current.add(url)
            return { kind: 'new' as const, id: url, file, url }
          })])
        }} />
      {preview !== null && <PhotoViewer urls={items.map(item => item.url)} alt="Appliance" index={preview} onClose={() => setPreview(null)} />}
    </section>
  )
}
