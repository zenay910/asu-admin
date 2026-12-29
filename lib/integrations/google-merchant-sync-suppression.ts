import { AsyncLocalStorage } from 'node:async_hooks'

/** Per-async-context flag; Node ALS is standard in the Next.js Node server runtime. */
const storage = new AsyncLocalStorage<boolean>()

/** True while nested inventory operations (e.g. sale) handle Google sync themselves. */
export function isGoogleMerchantSyncSuppressed(): boolean {
  return storage.getStore() === true
}

/**
 * Suppresses automatic Google sync inside nested `transitionApplianceState` calls.
 * Not exposed to client payloads — only server operations enter this scope.
 */
export function withGoogleMerchantSyncSuppressed<T>(
  operation: () => Promise<T>,
): Promise<T> {
  return storage.run(true, operation)
}