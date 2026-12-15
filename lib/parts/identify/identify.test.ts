import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { compatibilityIsSupported, mergeAcceptedFields } from './apply-fields'
import { htmlToText } from './fetch-page'
import { identifyPart } from './identify'
import { inspectCatalogPage } from './inspect-source'
import { buildCatalogQuery } from './query'
import {
  descriptiveComponentName,
  inventoryIdentifiers,
  isPublicHttpUrl,
  sanitizeVisualExtraction,
} from './text'
import type { CatalogHit, PageDocument, VisualExtraction } from './types'

const pumpPage = `
Model WTW5000DW1 parts diagram. Compatible models: WTW5000DW1.
Item 23 Drain pump, rear tub. Part Number: 5304512345
Item 24 Drain pump, front. Part Number: 5304519999
`

function page(url: string, text: string, title = 'Catalog'): PageDocument {
  return { url, title, text }
}

function deps(options: {
  inventory?: Awaited<ReturnType<Parameters<typeof identifyPart>[1]['findInventory']>>
  search?: (query: string) => Promise<
    | { status: 'ok'; hits: CatalogHit[] }
    | { status: 'unconfigured'; message: string }
    | { status: 'failed'; message: string }
  >
  pages?: Record<string, string>
}) {
  const calls = { inventory: [] as string[][], queries: [] as string[], reads: 0 }
  return {
    calls,
    identify: {
      findInventory: async (identifiers: string[]) => {
        calls.inventory.push(identifiers)
        return options.inventory ?? []
      },
      searchCatalog: async (query: string) => {
        calls.queries.push(query)
        if (!options.search) return { status: 'ok' as const, hits: [] }
        return options.search(query)
      },
      readPage: async (hit: CatalogHit) => {
        calls.reads += 1
        const text = options.pages?.[hit.url]
        if (text == null) return null
        return page(hit.url, text, hit.title)
      },
    },
  }
}

describe('part identification', () => {
  it('keeps a typed part number exact and shows an inventory match without searching', async () => {
    const harness = deps({
      inventory: [
        {
          id: 'part-1',
          partNumber: '012345-A',
          name: 'Inlet valve',
          quantityOnHand: 4,
          matchedOn: 'part_number',
          matchedIdentifier: '012345-A',
        },
      ],
    })
    const result = await identifyPart(
      {
        observedMarking: '012345-A',
        sourceModelNumber: 'MVWB765FW0',
        visual: null,
        visualError: null,
      },
      harness.identify,
    )

    assert.deepEqual(harness.calls.inventory, [['012345-A']])
    assert.equal(harness.calls.queries.length, 0)
    assert.equal(result.inventoryMatches[0]?.quantityOnHand, 4)
    assert.equal(result.candidates.length, 0)
    assert.equal(result.providerStatus, 'skipped')
  })

  it('reads a typed number from the catalog page and keeps leading zeros', async () => {
    const harness = deps({
      search: async () => ({
        status: 'ok',
        hits: [{ url: 'https://www.partselect.com/012345-A', title: 'PartSelect' }],
      }),
      pages: {
        'https://www.partselect.com/012345-A':
          'Part Number: 012345-A. Also see 999888. Fits model MVWB765FW0 parts diagram.',
      },
    })
    const result = await identifyPart(
      {
        observedMarking: '012345-A',
        sourceModelNumber: 'MVWB765FW0',
        visual: null,
        visualError: null,
      },
      harness.identify,
    )

    assert.equal(harness.calls.queries[0], '"012345-A" part "MVWB765FW0"')
    assert.equal(result.candidates[0]?.originalPartNumber, '012345-A')
    assert.equal(result.candidates[0]?.replacementPartNumber, null)
    assert.notEqual(result.candidates[0]?.originalPartNumber, '999888')
    assert.deepEqual(result.candidates[0]?.compatibleModels, ['MVWB765FW0'])

    const zeros = inspectCatalogPage({
      page: page('https://www.repairclinic.com/000123', 'Part Number: 123'),
      mode: 'identifier',
      observedIdentifier: '000123',
      applianceModel: null,
      componentType: null,
    })
    assert.equal(zeros.length, 0)

    const kept = inspectCatalogPage({
      page: page('https://www.repairclinic.com/000123', 'Part Number: 000123'),
      mode: 'identifier',
      observedIdentifier: '000123',
      applianceModel: null,
      componentType: null,
    })
    assert.equal(kept[0]?.originalPartNumber, '000123')
  })

  it('records an unclear photographed marking without turning it into a part number', async () => {
    const visual: VisualExtraction = {
      markings: [
        {
          text: 'B?3K-07',
          kind: 'possible_identifier',
          uncertain: true,
          uncertaintyNote: 'Second character is unclear.',
        },
      ],
      componentType: 'drain pump',
      componentTypeNote: 'The housing looks like a drain pump.',
    }
    const harness = deps({
      search: async () => ({
        status: 'ok',
        hits: [{ url: 'https://www.repairclinic.com/wtw', title: 'Diagram' }],
      }),
      pages: { 'https://www.repairclinic.com/wtw': pumpPage },
    })
    const result = await identifyPart(
      {
        observedMarking: '',
        sourceModelNumber: 'WTW5000DW1',
        visual,
        visualError: null,
      },
      harness.identify,
    )

    assert.deepEqual(harness.calls.inventory, [])
    assert.equal(harness.calls.queries[0], '"WTW5000DW1" "drain pump" parts')
    assert.equal(result.visual?.markings[0]?.uncertaintyNote, 'Second character is unclear.')
    assert.equal(result.candidates.length, 2)
    assert.ok(result.candidates.every((candidate) => candidate.originalPartNumber !== 'B?3K-07'))
    assert.ok(!harness.calls.queries[0]?.includes('?'))
  })

  it('does not guess a part number when the appliance model has no component type', async () => {
    const harness = deps({})
    const result = await identifyPart(
      {
        observedMarking: '',
        sourceModelNumber: 'WM2688HNM',
        visual: { markings: [], componentType: null, componentTypeNote: null },
        visualError: null,
      },
      harness.identify,
    )
    assert.equal(harness.calls.queries.length, 0)
    assert.equal(result.candidates.length, 0)
    assert.match(result.providerMessage ?? '', /No part number was guessed/)
  })

  it('searches an unmarked part by the full appliance model and component', async () => {
    const harness = deps({
      search: async () => ({
        status: 'ok',
        hits: [{ url: 'https://www.partselect.com/WTW5000DW1', title: 'WTW5000DW1 diagram' }],
      }),
      pages: { 'https://www.partselect.com/WTW5000DW1': pumpPage },
    })
    const result = await identifyPart(
      {
        observedMarking: '',
        sourceModelNumber: 'WTW5000DW1',
        visual: {
          markings: [],
          componentType: 'drain pump',
          componentTypeNote: 'No label is visible.',
        },
        visualError: null,
      },
      harness.identify,
    )

    assert.equal(buildCatalogQuery({
      observedIdentifier: null,
      applianceModel: 'MVWB765FW0',
      componentType: 'door boot',
    }), '"MVWB765FW0" "door boot" parts')
    assert.equal(result.candidates.length, 2)
    assert.deepEqual(
      result.candidates.map((candidate) => candidate.originalPartNumber).sort(),
      ['5304512345', '5304519999'],
    )
    for (const candidate of result.candidates) {
      assert.ok(candidate.sourceUrl.startsWith('https://'))
      assert.match(candidate.why, /WTW5000DW1/)
      assert.ok(candidate.distinguishingDetail)
      assert.notEqual(
        result.candidates[0]?.distinguishingDetail,
        result.candidates[1]?.distinguishingDetail,
      )
    }
  })

  it('suggests only a descriptive name for a loose part with no source appliance', async () => {
    const harness = deps({})
    const result = await identifyPart(
      {
        observedMarking: '',
        sourceModelNumber: '',
        visual: {
          markings: [],
          componentType: 'motor',
          componentTypeNote: 'Round motor housing, no label.',
        },
        visualError: null,
      },
      harness.identify,
    )

    assert.equal(harness.calls.queries.length, 0)
    assert.equal(result.candidates.length, 0)
    assert.equal(result.providerStatus, 'skipped')
    assert.equal(descriptiveComponentName('motor'), 'Motor')
    assert.match(result.providerMessage ?? '', /component type/i)
  })

  it('leaves identification empty when external search fails', async () => {
    const visual: VisualExtraction = {
      markings: [],
      componentType: 'lid switch',
      componentTypeNote: null,
    }
    const failed = deps({
      search: async () => ({ status: 'failed', message: 'Parts search failed (503).' }),
    })
    const result = await identifyPart(
      {
        observedMarking: 'WPW10321304',
        sourceModelNumber: '',
        visual,
        visualError: null,
      },
      failed.identify,
    )
    assert.equal(result.providerStatus, 'failed')
    assert.equal(result.candidates.length, 0)
    assert.equal(result.visual, visual)
    assert.equal(failed.calls.reads, 0)

    const unread = deps({
      search: async () => ({
        status: 'ok',
        hits: [{ url: 'https://www.partselect.com/missing', title: 'Missing' }],
      }),
      pages: {},
    })
    const unreadResult = await identifyPart(
      {
        observedMarking: 'WPW10321304',
        sourceModelNumber: '',
        visual: null,
        visualError: null,
      },
      unread.identify,
    )
    assert.equal(unreadResult.providerStatus, 'failed')
    assert.equal(unreadResult.candidates.length, 0)
    assert.ok((unreadResult.providerMessage ?? '').includes('No part number was taken'))
  })

  it('keeps the observed number, original number, and replacement number distinct', () => {
    const candidates = inspectCatalogPage({
      page: page(
        'https://www.partselect.com/W10876600',
        'Part Number: W10876600. This part replaces WPW10348269.',
      ),
      mode: 'identifier',
      observedIdentifier: 'WPW10348269',
      applianceModel: null,
      componentType: null,
    })
    assert.equal(candidates[0]?.originalPartNumber, 'WPW10348269')
    assert.equal(candidates[0]?.replacementPartNumber, 'W10876600')
    assert.notEqual(candidates[0]?.originalPartNumber, candidates[0]?.replacementPartNumber)
  })

  it('does not treat the appliance brand or an unlabeled page header as the part manufacturer', () => {
    const filler = `${'filler '.repeat(80)}`
    const candidates = inspectCatalogPage({
      page: page(
        'https://example.com/diagram',
        `Brand: Whirlpool ${filler} Model WTW5000DW1 parts diagram. Drain pump. Part Number: 5304512345`,
      ),
      mode: 'model-component',
      observedIdentifier: null,
      applianceModel: 'WTW5000DW1',
      componentType: 'drain pump',
    })
    assert.equal(candidates[0]?.originalPartNumber, '5304512345')
    assert.equal(candidates[0]?.manufacturer, null)

    const headerOnly = inspectCatalogPage({
      page: page(
        'https://www.whirlpool.com/parts',
        'Whirlpool washer parts diagram for model WTW5000DW1. Part Number: 5304512345',
      ),
      mode: 'identifier',
      observedIdentifier: '5304512345',
      applianceModel: 'WTW5000DW1',
      componentType: null,
    })
    assert.equal(headerOnly[0]?.manufacturer, null)
    assert.deepEqual(headerOnly[0]?.compatibleModels, ['WTW5000DW1'])
  })

  it('does not record compatibility for a different model suffix', () => {
    const candidates = inspectCatalogPage({
      page: page(
        'https://www.repairclinic.com/wtw',
        'Compatible with WTW5000DW. Part Number: 5304512345',
      ),
      mode: 'identifier',
      observedIdentifier: '5304512345',
      applianceModel: 'WTW5000DW1',
      componentType: null,
    })
    assert.deepEqual(candidates[0]?.compatibleModels, [])
  })

  it('does not promote a casting code to a nearby unrelated part number', () => {
    const candidates = inspectCatalogPage({
      page: page(
        'https://www.encompass.com/casting',
        'Casting 4456-2. Part Number: W999999. Brand: Emerson.',
      ),
      mode: 'identifier',
      observedIdentifier: '4456-2',
      applianceModel: null,
      componentType: null,
    })
    assert.equal(candidates[0]?.originalPartNumber, null)
    assert.equal(candidates[0]?.manufacturer, 'Emerson')
    assert.match(candidates[0]?.why ?? '', /does not say what that marking identifies/)
  })

  it('ignores logos and uncertain characters as inventory identifiers', () => {
    const sanitized = sanitizeVisualExtraction({
      markings: [
        { text: 'Emerson', kind: 'logo', uncertain: false },
        { text: 'W?103', kind: 'possible_identifier', uncertain: false, uncertainty_note: 'Second character is unclear.' },
      ],
      component_type: 'WPW9999999',
    })
    assert.equal(sanitized?.componentType, null)
    assert.equal(sanitized?.markings[1]?.uncertain, true)
    assert.deepEqual(
      inventoryIdentifiers('', sanitized?.markings ?? []),
      [],
    )
  })

  it('preserves a manually entered part number unless that field is explicitly replaced', () => {
    const current = {
      part_number: 'KEEP-ME',
      name: '',
      observed_marking: '012345-A',
    }
    const kept = mergeAcceptedFields(
      current,
      { part_number: '012345-A', name: 'Inlet valve' },
      ['name'],
    )
    assert.equal(kept.part_number, 'KEEP-ME')
    assert.equal(kept.name, 'Inlet valve')
    assert.equal(kept.observed_marking, '012345-A')

    const replaced = mergeAcceptedFields(
      current,
      { part_number: '012345-A' },
      ['part_number'],
    )
    assert.equal(replaced.part_number, '012345-A')
  })

  it('records compatibility only when the source lists that exact model', () => {
    assert.equal(
      compatibilityIsSupported(
        {
          acceptedSourceUrl: 'https://www.partselect.com/WTW5000DW1',
          compatibleModels: ['WTW5000DW1'],
        },
        'WTW5000DW1',
      ),
      true,
    )
    assert.equal(
      compatibilityIsSupported(
        {
          acceptedSourceUrl: 'https://www.partselect.com/WTW5000DW1',
          compatibleModels: ['WTW5000DW'],
        },
        'WTW5000DW1',
      ),
      false,
    )
    assert.equal(
      compatibilityIsSupported(
        { acceptedSourceUrl: null, compatibleModels: ['WTW5000DW1'] },
        'WTW5000DW1',
      ),
      false,
    )
  })

  it('strips scripts from catalog html and rejects private fetch targets', () => {
    const text = htmlToText(
      '<html><script>Part Number: FAKE123</script><title>Pump</title><body>Part Number: 5304512345</body></html>',
    )
    assert.equal(text.includes('FAKE123'), false)
    assert.equal(text.includes('5304512345'), true)
    assert.equal(isPublicHttpUrl('https://www.partselect.com/a'), true)
    assert.equal(isPublicHttpUrl('http://127.0.0.1/secret'), false)
    assert.equal(isPublicHttpUrl('http://169.254.169.254/latest'), false)
  })
})
