'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  mergeSupplierLinks,
  parseSupplierLinks,
} from '@/lib/parts/identify/supplier-page'
import { normalizeSupplierUrl } from '@/lib/parts/identify/suppliers'
import type { SupplierLink, SupplierLinkSupport } from '@/lib/parts/identify/types'

const SUPPORT_LABEL: Record<SupplierLinkSupport, string> = {
  original: 'Original part',
  replacement: 'Replacement',
  diagram: 'Model diagram',
  'photo-reference': 'Photo reference',
}

function LinkDetails({ link }: { link: SupplierLink }) {
  return (
    <div className="min-w-0 space-y-1">
      <a
        href={link.url}
        target="_blank"
        rel="noreferrer"
        className="text-sm font-medium text-foreground underline underline-offset-2"
      >
        {link.supplierName}
      </a>
      <p className="text-xs text-muted-foreground">
        {link.kind === 'shortcut'
          ? 'Search shortcut. This is not a found listing.'
          : link.kind === 'manual'
            ? 'Added by hand.'
            : null}
        {link.support ? (
          <span>{link.kind === 'found' ? '' : ' '}{SUPPORT_LABEL[link.support]}</span>
        ) : null}
        {link.numberShown ? <span> · Number shown {link.numberShown}</span> : null}
        {link.supplierCatalogId ? (
          <span> · Supplier catalog ID {link.supplierCatalogId}</span>
        ) : null}
        {link.availability ? (
          <span>
            {' '}
            · {link.availability}
            {link.checkedAt ? ` (checked ${link.checkedAt})` : ''}
          </span>
        ) : null}
      </p>
      {link.support === 'photo-reference' ? (
        <p className="text-xs text-muted-foreground">
          A seller photo or title is not a manufacturer part number or a compatibility record.
        </p>
      ) : null}
    </div>
  )
}

export default function SupplierLinksSection({
  initialJson,
  found,
  shortcuts,
  observedMarking,
  sourceModelNumber,
}: {
  initialJson: string
  found: SupplierLink[]
  shortcuts: SupplierLink[]
  observedMarking: string
  sourceModelNumber: string
}) {
  const [saved, setSaved] = useState<SupplierLink[]>(() => {
    try {
      return parseSupplierLinks(JSON.parse(initialJson || '[]'))
    } catch {
      return []
    }
  })
  const [selected, setSelected] = useState<string[]>(() =>
    saved.map((link) => normalizeSupplierUrl(link.url)),
  )
  const [seenFound, setSeenFound] = useState('')
  const [paste, setPaste] = useState('')
  const [pasteError, setPasteError] = useState<string | null>(null)
  const [pasting, setPasting] = useState(false)

  const foundKey = found.map((link) => link.url).join('|')
  if (seenFound !== foundKey) {
    setSeenFound(foundKey)
    if (found.length > 0) {
      setSaved((current) => mergeSupplierLinks(current, found))
    }
  }

  const selectedLinks = saved.filter((link) =>
    selected.includes(normalizeSupplierUrl(link.url)),
  )

  const toggle = (url: string, checked: boolean) => {
    const key = normalizeSupplierUrl(url)
    setSelected((current) =>
      checked ? [...current, key] : current.filter((entry) => entry !== key),
    )
  }

  const addShortcut = (link: SupplierLink) => {
    setSaved((current) => mergeSupplierLinks(current, [{ ...link, kind: 'shortcut' }]))
    toggle(link.url, true)
  }

  const addPasted = async () => {
    setPasting(true)
    setPasteError(null)
    try {
      const response = await fetch('/api/parts/identify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pastedUrl: paste,
          observedMarking,
          sourceModelNumber,
        }),
      })
      const body = (await response.json().catch(() => null)) as {
        error?: string
        link?: SupplierLink
      } | null
      if (!response.ok || !body?.link) {
        setPasteError(body?.error || 'That URL could not be added.')
        return
      }
      setSaved((current) => mergeSupplierLinks(current, [body.link as SupplierLink]))
      toggle(body.link.url, true)
      setPaste('')
    } catch {
      setPasteError('That URL could not be added. The rest of the form was not changed.')
    } finally {
      setPasting(false)
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-semibold text-foreground">Supplier links</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Select the pages to save with this part. Saved links open again without another lookup.
        </p>
      </div>

      {saved.length > 0 ? (
        <ul className="space-y-2">
          {saved.map((link) => {
            const key = normalizeSupplierUrl(link.url)
            return (
              <li key={key} className="flex items-start gap-2 rounded-md border border-border bg-background p-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={selected.includes(key)}
                  onChange={(event) => toggle(link.url, event.target.checked)}
                  aria-label={`Save ${link.supplierName}`}
                />
                <LinkDetails link={link} />
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          No supplier page is selected yet. You can still save the part and its photo.
        </p>
      )}

      {shortcuts.filter((link) => !saved.some((item) => normalizeSupplierUrl(item.url) === normalizeSupplierUrl(link.url))).length > 0 ? (
        <div className="space-y-2 rounded-md border border-dashed border-border p-3">
          <p className="text-sm font-medium text-foreground">Search a supplier</p>
          <p className="text-xs text-muted-foreground">
            These open a supplier search. They are not found listings.
          </p>
          <ul className="space-y-2">
            {shortcuts
              .filter((link) => !saved.some((item) => normalizeSupplierUrl(item.url) === normalizeSupplierUrl(link.url)))
              .map((link) => (
              <li key={link.supplierId ?? link.url} className="flex flex-wrap items-center gap-2">
                <a
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-medium underline underline-offset-2"
                >
                  Search {link.supplierName}
                </a>
                <Button type="button" variant="ghost" size="sm" onClick={() => addShortcut(link)}>
                  Save shortcut
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1 space-y-1">
          <Label htmlFor="pasted_supplier_url">Supplier URL</Label>
          <Input
            id="pasted_supplier_url"
            value={paste}
            onChange={(event) => setPaste(event.target.value)}
            placeholder="Paste a product or diagram page"
            autoComplete="off"
          />
        </div>
        <Button type="button" variant="outline" disabled={pasting || !paste.trim()} onClick={() => void addPasted()}>
          {pasting ? 'Adding…' : 'Add link'}
        </Button>
      </div>
      {pasteError ? <p className="text-sm text-destructive">{pasteError}</p> : null}

      <input type="hidden" name="supplier_links" value={JSON.stringify(selectedLinks)} />
    </div>
  )
}
