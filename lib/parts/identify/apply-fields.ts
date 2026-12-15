export function mergeAcceptedFields<T extends Record<string, string>>(
  current: T,
  proposal: Partial<T>,
  replaceKeys: Array<keyof T>,
): T {
  const next: Record<string, string> = { ...current }
  for (const key of replaceKeys) {
    const proposed = proposal[key]
    if (typeof proposed !== 'string' || !proposed.trim()) continue
    next[String(key)] = proposed
  }
  return next as T
}

export function compatibilityIsSupported(
  identification: {
    acceptedSourceUrl?: string | null
    compatibleModels?: string[] | null
  } | null,
  sourceModelNumber: string,
): boolean {
  const model = sourceModelNumber.trim()
  if (!identification?.acceptedSourceUrl || !model) return false
  return (identification.compatibleModels ?? []).some(
    (entry) => entry.trim().toLowerCase() === model.toLowerCase(),
  )
}
