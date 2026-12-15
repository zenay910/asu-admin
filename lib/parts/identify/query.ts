export type CatalogQueryInput = {
  observedIdentifier: string | null
  applianceModel: string | null
  componentType: string | null
}

export function buildCatalogQuery(input: CatalogQueryInput): string | null {
  const identifier = input.observedIdentifier?.trim() ?? ''
  const model = input.applianceModel?.trim() ?? ''
  const component = input.componentType?.trim() ?? ''

  if (identifier) {
    const parts = [`"${identifier}"`, 'part']
    if (model) parts.push(`"${model}"`)
    return parts.join(' ')
  }

  if (model && component) {
    return `"${model}" "${component}" parts`
  }

  return null
}

export { isPreferredCatalogHost } from './suppliers'
