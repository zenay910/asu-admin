import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { catalogHits, groundingHits } from './gemini-search'

describe('gemini catalog search hits', () => {
  it('keeps source pages from grounding metadata and ignores part numbers written in the answer', () => {
    const hits = groundingHits({
      candidates: [
        {
          content: {
            parts: [
              {
                text: 'The part number is WPW99999999. See https://evil.example/fake-part',
              },
            ],
          },
          groundingMetadata: {
            groundingChunks: [
              {
                web: {
                  uri: 'https://www.partselect.com/WPW10512946.htm',
                  title: 'PartSelect',
                },
              },
              {
                web: {
                  uri: 'https://www.partselect.com/WPW10512946.htm',
                  title: 'Duplicate',
                },
              },
              { web: { uri: 'http://127.0.0.1/secret', title: 'Local' } },
              { web: { uri: 'not a url', title: 'Broken' } },
            ],
          },
        },
      ],
    })

    assert.deepEqual(hits, [
      {
        url: 'https://www.partselect.com/WPW10512946.htm',
        title: 'PartSelect',
      },
    ])
  })

  it('reads citation urls from the search response and keeps at most twelve', () => {
    const hits = groundingHits({
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: 'Invented part ABC-123 and https://not-a-citation.example/nope',
              annotations: [
                {
                  type: 'url_citation',
                  url: 'https://www.repairclinic.com/Shop-For-Parts',
                  title: 'Repair Clinic',
                },
                { type: 'note', url: 'https://ignored.example/note' },
              ],
            },
          ],
        },
      ],
      candidates: [
        {
          groundingMetadata: {
            groundingChunks: Array.from({ length: 12 }, (_, index) => index + 1).map((index) => ({
              web: {
                uri: `https://www.encompass.com/item/${index}`,
                title: `Item ${index}`,
              },
            })),
          },
        },
      ],
    })

    assert.equal(hits.length, 12)
    assert.equal(hits[0]?.url, 'https://www.repairclinic.com/Shop-For-Parts')
    assert.ok(hits.every((hit) => !hit.url.includes('not-a-citation')))
    assert.ok(hits.every((hit) => !hit.title.includes('ABC-123')))
  })

  it('keeps manufacturer and distributor catalog pages only', () => {
    const hits = catalogHits([
      { url: 'https://www.youtube.com/watch?v=abc', title: 'Video' },
      { url: 'https://www.partselect.com/WPW10512946.htm', title: 'PartSelect' },
      { url: 'https://www.reliableparts.com/product/WPW10512946', title: 'Reliable Parts' },
      { url: 'https://www.ebay.com/itm/123', title: 'eBay' },
    ])
    assert.deepEqual(
      hits.map((hit) => hit.title),
      ['Reliable Parts', 'eBay'],
    )
  })
})
