import { isPreferredCatalogHost } from './query'
import type { CatalogCandidate, PageDocument } from './types'
import { findExactToken, sameIdentifier } from './text'

type LabeledNumber = { token: string; index: number }

const PART_TOKEN = String.raw`[A-Za-z0-9](?:[A-Za-z0-9./-]{0,38}[A-Za-z0-9])?`

function acceptedToken(token: string | undefined): string | null {
  if (!token || token.length < 3 || token.length > 40 || !/\d/.test(token)) return null
  return token
}

export type InspectInput = {
  page: PageDocument
  mode: 'identifier' | 'model-component'
  observedIdentifier: string | null
  applianceModel: string | null
  componentType: string | null
}

function labeledPartNumbers(text: string): LabeledNumber[] {
  const re = new RegExp(
    String.raw`(?:(?:mfg|oem|manufacturer(?:'s)?|replacement)\s+)?part\s*(?:number|no\.?|#)\s*[:#-]?\s*(${PART_TOKEN})`,
    'gi',
  )
  const found: LabeledNumber[] = []
  for (const match of text.matchAll(re)) {
    const token = acceptedToken(match[1])
    const index = match.index
    if (!token || index == null) continue
    if (found.some((row) => sameIdentifier(row.token, token))) continue
    found.push({ token, index })
  }
  return found
}

function firstToken(pattern: RegExp, text: string): string | null {
  const match = pattern.exec(text)
  const token = acceptedToken(match?.[1])
  return token
}

function manufacturerNear(text: string, index: number): string | null {
  const window = text.slice(Math.max(0, index - 200), Math.min(text.length, index + 200))
  const match = /(?:manufacturer|brand)\s*[:\-]\s*([A-Za-z][A-Za-z0-9&.'’ -]{1,40})/i.exec(
    window,
  )
  if (!match) return null
  const name = match[1].trim().replace(/[.\s]+$/, '')
  if (!name || /^(part|number|model|compatible|replaces)$/i.test(name)) return null
  return name
}

function excerptAround(text: string, index: number, tokenLength: number): string | null {
  const compact = text
    .slice(Math.max(0, index - 80), Math.min(text.length, index + tokenLength + 80))
    .replace(/\s+/g, ' ')
    .trim()
  if (compact.length <= tokenLength + 2) return null
  return compact.slice(0, 160)
}

function phraseOnPage(text: string, phrase: string): string | null {
  return findExactToken(text, phrase)
}

function indexesOfPhrase(text: string, phrase: string): number[] {
  const preserved = phrase.trim()
  if (!preserved) return []
  const escaped = preserved.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(escaped, 'gi')
  const indexes: number[] = []
  for (const match of text.matchAll(re)) {
    if (match.index != null) indexes.push(match.index)
    if (indexes.length >= 8) break
  }
  return indexes
}

function hasFitLanguage(text: string): boolean {
  return /compatible|\bfits\b|for model|used on|parts list|parts diagram/i.test(text)
}

function compatibleModels(text: string, model: string | null): string[] {
  if (!model) return []
  const found = findExactToken(text, model)
  if (!found || !hasFitLanguage(text)) return []
  return [found]
}

function candidateShell(
  page: PageDocument,
  fields: Omit<CatalogCandidate, 'sourceUrl' | 'sourceTitle'>,
): CatalogCandidate {
  return {
    sourceUrl: page.url,
    sourceTitle: page.title,
    ...fields,
  }
}

function inspectIdentifier(input: InspectInput): CatalogCandidate[] {
  const observed = input.observedIdentifier?.trim() ?? ''
  if (!observed) return []
  const token = findExactToken(input.page.text, observed)
  if (!token) return []

  const labeled = labeledPartNumbers(input.page.text).filter(
    (row) => !input.applianceModel || !sameIdentifier(row.token, input.applianceModel),
  )
  const labeledSame = labeled.find((row) => sameIdentifier(row.token, token))
  const replaced = firstToken(
    new RegExp(
      String.raw`(?:replaces|replacement for|supersedes|substitute for)\s*[:#]?\s*(${PART_TOKEN})`,
      'i',
    ),
    input.page.text,
  )
  const replacedBy = firstToken(
    new RegExp(String.raw`(?:replaced by|superseded by)\s*[:#]?\s*(${PART_TOKEN})`, 'i'),
    input.page.text,
  )

  let original: string | null = null
  let replacement: string | null = null
  let anchor = labeledSame?.index ?? input.page.text.toLowerCase().indexOf(token.toLowerCase())

  if (labeledSame) {
    original = labeledSame.token
    if (replacedBy && !sameIdentifier(replacedBy, original)) {
      replacement = findExactToken(input.page.text, replacedBy)
    } else if (replaced && !sameIdentifier(replaced, original)) {
      replacement = original
      original = findExactToken(input.page.text, replaced)
    }
  } else if (replaced && sameIdentifier(replaced, token)) {
    original = token
    const others = labeled.filter((row) => !sameIdentifier(row.token, token))
    if (others.length === 1) {
      replacement = others[0].token
      anchor = others[0].index
    }
  }

  const why = original && replacement
    ? `This page lists ${replacement} and says it replaces ${original}.`
    : original
      ? `This page labels ${original} as the part number.`
      : `This page contains ${token}, but it does not say what that marking identifies.`

  const component = input.componentType
    ? phraseOnPage(input.page.text, input.componentType)
    : null

  return [
    candidateShell(input.page, {
      why,
      distinguishingDetail: anchor >= 0 ? excerptAround(input.page.text, anchor, token.length) : null,
      originalPartNumber: original,
      replacementPartNumber: replacement,
      manufacturer: anchor >= 0 ? manufacturerNear(input.page.text, anchor) : null,
      name: component,
      componentType: component,
      compatibleModels: compatibleModels(input.page.text, input.applianceModel),
    }),
  ]
}

function inspectModelComponent(input: InspectInput): CatalogCandidate[] {
  const model = input.applianceModel?.trim() ?? ''
  const component = input.componentType?.trim() ?? ''
  if (!model || !component) return []
  const modelOnPage = findExactToken(input.page.text, model)
  const componentOnPage = phraseOnPage(input.page.text, component)
  if (!modelOnPage || !componentOnPage) return []

  const componentIndexes = indexesOfPhrase(input.page.text, component)
  const labeled = labeledPartNumbers(input.page.text).filter((row) => {
    if (sameIdentifier(row.token, model)) return false
    return componentIndexes.some((index) => Math.abs(row.index - index) <= 180)
  })

  if (labeled.length === 0) {
    if (!hasFitLanguage(input.page.text)) return []
    const componentIndex = componentIndexes[0] ?? 0
    return [
      candidateShell(input.page, {
        why: `This page lists model ${modelOnPage} and ${componentOnPage}, and it does not give a part number.`,
        distinguishingDetail: excerptAround(input.page.text, componentIndex, componentOnPage.length),
        originalPartNumber: null,
        replacementPartNumber: null,
        manufacturer: manufacturerNear(input.page.text, componentIndex),
        name: componentOnPage,
        componentType: componentOnPage,
        compatibleModels: compatibleModels(input.page.text, model),
      }),
    ]
  }

  return labeled.map((row) =>
    candidateShell(input.page, {
      why: `This page lists part number ${row.token} next to ${componentOnPage} for model ${modelOnPage}.`,
      distinguishingDetail: excerptAround(input.page.text, row.index, row.token.length),
      originalPartNumber: row.token,
      replacementPartNumber: null,
      manufacturer: manufacturerNear(input.page.text, row.index),
      name: componentOnPage,
      componentType: componentOnPage,
      compatibleModels: compatibleModels(input.page.text, model),
    }),
  )
}

export function inspectCatalogPage(input: InspectInput): CatalogCandidate[] {
  if (!input.page.url || !input.page.text.trim()) return []
  if (input.mode === 'identifier') return inspectIdentifier(input)
  return inspectModelComponent(input)
}

function candidateScore(candidate: CatalogCandidate): number {
  let score = 0
  if (isPreferredCatalogHost(candidate.sourceUrl)) score += 3
  if (candidate.originalPartNumber) score += 4
  if (candidate.distinguishingDetail) score += 2
  if (candidate.compatibleModels.length > 0) score += 1
  return score
}

export function selectCandidates(candidates: CatalogCandidate[]): CatalogCandidate[] {
  const numbered = candidates.filter(
    (candidate) => candidate.originalPartNumber || candidate.replacementPartNumber,
  )
  const pool = numbered.length > 0 ? numbered : candidates
  return [...pool]
    .sort((left, right) => candidateScore(right) - candidateScore(left))
    .slice(0, 3)
}
