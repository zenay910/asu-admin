import './google-merchant.test-setup.mjs'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { APPLIANCE_ID, appliance, merchantConfig } from './google-merchant.test-fixtures.mjs'

const {
  mapApplianceToProductInput,
  mapApplianceToLocalInventoryInput,
  buildStorefrontProductUrl,
  buildLegacyLocalProductId,
  getMirroredStorefrontProductId,
} = await import('./google-merchant.ts')

describe('Merchant payload mapping', () => {
  const config = merchantConfig()
  const image = 'https://cdn.example/photo.jpg'
  const row = appliance()

  it('stable offer id and mirrored product uuid', () => {
    const input = mapApplianceToProductInput(row, image, 'IN_STOCK', config)
    assert.equal(input.offerId, APPLIANCE_ID)
    assert.equal(getMirroredStorefrontProductId(row), APPLIANCE_ID)
  })

  it('storefront /products/{uuid} and trailing slash base', () => {
    const input = mapApplianceToProductInput(
      row,
      image,
      'IN_STOCK',
      merchantConfig({ storefrontBaseUrl: 'https://store.example.com/' }),
    )
    assert.equal(
      input.productAttributes.link,
      `https://store.example.com/products/${APPLIANCE_ID}`,
    )
    assert.equal(
      buildStorefrontProductUrl('https://store.example.com/', APPLIANCE_ID),
      `https://store.example.com/products/${APPLIANCE_ID}`,
    )
  })

  it('title, description, brand, price, condition', () => {
    const input = mapApplianceToProductInput(row, image, 'IN_STOCK', config)
    assert.equal(input.productAttributes.title, 'Test Washer')
    assert.equal(input.productAttributes.description, 'Works great')
    assert.equal(input.productAttributes.brand, 'Speed Queen')
    assert.equal(input.productAttributes.price.amountMicros, '899000000')
    assert.equal(input.productAttributes.price.currencyCode, 'USD')
    assert.equal(input.productAttributes.condition, 'USED')
    const newer = mapApplianceToProductInput(
      appliance({ condition: 'New' }),
      image,
      'IN_STOCK',
      config,
    )
    assert.equal(newer.productAttributes.condition, 'NEW')
  })

  it('image link feed label and content language', () => {
    const input = mapApplianceToProductInput(row, image, 'IN_STOCK', config)
    assert.equal(input.productAttributes.imageLink, image)
    assert.equal(input.feedLabel, 'US')
    assert.equal(input.contentLanguage, 'en')
  })

  it('local inventory and legacy local product id', () => {
    const local = mapApplianceToLocalInventoryInput(row, 'OUT_OF_STOCK', config)
    assert.equal(local.storeCode, 'STORE01')
    assert.equal(local.localInventoryAttributes.availability, 'OUT_OF_STOCK')
    assert.equal(local.localInventoryAttributes.price.amountMicros, '899000000')
    const legacyId = buildLegacyLocalProductId(config, row.id)
    assert.equal(legacyId, `local~en~US~${APPLIANCE_ID}`)
  })
})