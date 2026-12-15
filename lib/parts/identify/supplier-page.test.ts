import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { supplierSiteQuery, suppliersForSearch } from './suppliers'
import {
  inspectSupplierPage,
  mergeSupplierLinks,
  supplierShortcuts,
} from './supplier-page'
import type { PageDocument, SupplierLink } from './types'

function page(url: string, text: string): PageDocument {
  return { url, title: 'Catalog', text }
}

const checkedAt = '2026-12-14'

describe('supplier links', () => {
  it('searches the preferred suppliers in one query and adds Samsung only for Samsung', () => {
    const whirlpool = suppliersForSearch('Whirlpool')
    assert.deepEqual(
      whirlpool.map((source) => source.id),
      ['reliable-parts', 'applianceparts', 'sears-partsdirect', 'appliancepartspros', 'ebay'],
    )
    const samsung = suppliersForSearch('Samsung')
    assert.ok(samsung.some((source) => source.id === 'samsung-parts'))
    const query = supplierSiteQuery('"WPW10512946" part', whirlpool)
    assert.equal(query.includes('site:reliableparts.com'), true)
    assert.equal(query.includes('site:applianceparts.com'), true)
    assert.equal(query.includes('site:searspartsdirect.com'), true)
    assert.equal(query.includes('site:samsungparts.com'), false)
    assert.equal(query.split('site:').length - 1, whirlpool.length)
  })

  it('keeps the manufacturer number and the supplier catalog id apart', () => {
    const link = inspectSupplierPage({
      page: page(
        'https://www.reliableparts.com/product/WPW10512946',
        'Manufacturer part number: WPW10512946 Item number: R-4412 In stock',
      ),
      observedIdentifier: 'WPW10512946',
      applianceModel: null,
      componentType: null,
      checkedAt,
    })
    assert.equal(link?.support, 'original')
    assert.equal(link?.manufacturerPartNumber, 'WPW10512946')
    assert.equal(link?.supplierCatalogId, 'R-4412')
    assert.equal(link?.numberShown, 'WPW10512946')
    assert.equal(link?.availability, 'In stock')
    assert.equal(link?.checkedAt, checkedAt)
  })

  it('treats the shown part number as the replacement when the page says it replaces another number', () => {
    const link = inspectSupplierPage({
      page: page(
        'https://www.appliancepartspros.com/whirlpool-tri-ring-wpw10512946-ap6022517.html',
        'Part Number WPW10512946 replaces AP6022517, W10512946. Out of stock.',
      ),
      observedIdentifier: 'WPW10512946',
      applianceModel: null,
      componentType: null,
      checkedAt,
    })
    assert.equal(link?.support, 'replacement')
    assert.equal(link?.numberShown, 'WPW10512946')
    assert.equal(link?.manufacturerPartNumber, 'WPW10512946')
    assert.equal(link?.availability, 'Out of stock')
    assert.notEqual(link?.manufacturerPartNumber, 'AP6022517')
  })

  it('records a replacement without copying it over the original number', () => {
    const link = inspectSupplierPage({
      page: page(
        'https://www.applianceparts.com/product/AP6022517',
        'Part number: AP6022517 Replaces WPW10512946',
      ),
      observedIdentifier: 'WPW10512946',
      applianceModel: null,
      componentType: null,
      checkedAt,
    })
    assert.equal(link?.support, 'replacement')
    assert.equal(link?.manufacturerPartNumber, 'AP6022517')
    assert.equal(link?.numberShown, 'AP6022517')
    assert.notEqual(link?.manufacturerPartNumber, 'WPW10512946')
  })

  it('links one labeled part on a model page without treating a long parts list as that part', () => {
    const single = inspectSupplierPage({
      page: page(
        'https://www.appliancepartspros.com/lg-drain-pump-4681ea2001t.html',
        'WM2688HNM drain pump. Part number: 4681EA2001T',
      ),
      observedIdentifier: null,
      applianceModel: 'WM2688HNM',
      componentType: 'drain pump',
      checkedAt,
    })
    assert.equal(single?.support, 'original')
    assert.equal(single?.numberShown, '4681EA2001T')
    assert.equal(single?.manufacturerPartNumber, '4681EA2001T')

    const many = inspectSupplierPage({
      page: page(
        'https://www.appliancepartspros.com/wm2688hnm-parts.html',
        'WM2688HNM drain pump. Part number: 4681EA2001T Part number: 5220FR2006H',
      ),
      observedIdentifier: null,
      applianceModel: 'WM2688HNM',
      componentType: 'drain pump',
      checkedAt,
    })
    assert.equal(many, null)
  })

  it('uses the model and component page as a diagram', () => {
    const link = inspectSupplierPage({
      page: page(
        'https://www.searspartsdirect.com/model/WM2688HNM/parts',
        'WM2688HNM parts diagram for the drain pump',
      ),
      observedIdentifier: null,
      applianceModel: 'WM2688HNM',
      componentType: 'drain pump',
      checkedAt,
    })
    assert.equal(link?.support, 'diagram')
    assert.equal(link?.supplierName, 'Sears PartsDirect')
    assert.equal(link?.numberShown, null)
    assert.equal(link?.availability, null)
  })

  it('keeps a discontinued page that names the part and does not invent stock', () => {
    const link = inspectSupplierPage({
      page: page(
        'https://www.reliableparts.com/product/285753A',
        '285753A is discontinued. No longer available.',
      ),
      observedIdentifier: '285753A',
      applianceModel: null,
      componentType: null,
      checkedAt,
    })
    assert.equal(link?.discontinued, true)
    assert.equal(link?.availability, 'Discontinued')
    assert.equal(link?.checkedAt, checkedAt)
    assert.equal(link?.manufacturerPartNumber, null)
    assert.equal(link?.numberShown, '285753A')
  })

  it('treats an eBay listing as a photo reference and not a manufacturer number', () => {
    const link = inspectSupplierPage({
      page: page(
        'https://www.ebay.com/itm/285753',
        'Vintage washer part 285753A photo of the old pump',
      ),
      observedIdentifier: '285753A',
      applianceModel: 'WM2688HNM',
      componentType: 'drain pump',
      checkedAt,
    })
    assert.equal(link?.support, 'photo-reference')
    assert.equal(link?.manufacturerPartNumber, null)
    assert.equal(link?.supplierCatalogId, null)
    assert.equal(link?.numberShown, '285753A')
  })

  it('does not treat a supplier search page as a found listing', () => {
    const link = inspectSupplierPage({
      page: page(
        'https://www.reliableparts.com/catalogsearch/result/?q=WPW10512946',
        'Part number: WPW10512946',
      ),
      observedIdentifier: 'WPW10512946',
      applianceModel: null,
      componentType: null,
      checkedAt,
    })
    assert.equal(link, null)
  })

  it('does not turn an unlabeled supplier page into a found listing', () => {
    const link = inspectSupplierPage({
      page: page(
        'https://www.reliableparts.com/product/other',
        'Shop replacement parts for washers.',
      ),
      observedIdentifier: 'WPW10512946',
      applianceModel: null,
      componentType: null,
      checkedAt,
    })
    assert.equal(link, null)
  })

  it('keeps manual links, drops duplicate urls, and lists shortcuts separately', () => {
    const manual: SupplierLink = {
      url: 'https://www.reliableparts.com/product/mine/',
      supplierId: 'reliable-parts',
      supplierName: 'Reliable Parts',
      kind: 'manual',
      support: null,
      numberShown: null,
      manufacturerPartNumber: null,
      supplierCatalogId: null,
      availability: null,
      checkedAt: null,
      discontinued: false,
    }
    const found: SupplierLink = {
      ...manual,
      url: 'https://www.reliableparts.com/product/mine',
      kind: 'found',
      support: 'original',
      numberShown: 'WPW10512946',
    }
    const other: SupplierLink = {
      ...manual,
      url: 'https://www.applianceparts.com/product/AP1',
      supplierId: 'applianceparts',
      supplierName: 'ApplianceParts.com',
      kind: 'found',
    }
    const merged = mergeSupplierLinks([manual], [found, other])
    assert.equal(merged.length, 2)
    assert.equal(merged[0]?.kind, 'manual')
    assert.equal(merged[1]?.supplierId, 'applianceparts')

    const shortcuts = supplierShortcuts({
      brand: 'LG',
      term: 'WPW10512946',
      found: merged,
    })
    assert.equal(shortcuts.some((link) => link.supplierId === 'reliable-parts'), false)
    assert.equal(shortcuts.some((link) => link.supplierId === 'samsung-parts'), false)
    assert.ok(shortcuts.every((link) => link.kind === 'shortcut'))
    assert.equal(merged.some((link) => link.kind === 'shortcut'), false)
  })
})
