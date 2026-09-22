export type LocalTx = {
  hash: `0x${string}`
  kind: 'swap' | 'approve' | 'wrap' | 'limit' | 'limit-cancel' | 'add-liquidity' | 'remove-liquidity'
  summary: string
  at: number
}

const KEY = 'bagswap.activity'
const listeners = new Set<() => void>()

/**
 * React `useSyncExternalStore` requires getSnapshot to return a *stable*
 * reference when data has not changed. Returning `[]` or `parsed.slice()` on
 * every call makes Object.is fail and triggers error #185 (max update depth).
 */
let snapshot: LocalTx[] = []

function hydrate(): LocalTx[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as LocalTx[]
    return Array.isArray(parsed) ? parsed.slice(0, 40) : []
  } catch {
    return []
  }
}

snapshot = hydrate()

export function listLocalTx(): LocalTx[] {
  return snapshot
}

export function recordLocalTx(entry: LocalTx) {
  snapshot = [entry, ...snapshot.filter((item) => item.hash !== entry.hash)].slice(0, 40)
  try {
    localStorage.setItem(KEY, JSON.stringify(snapshot))
  } catch {
    /* quota / private mode */
  }
  listeners.forEach((listener) => listener())
}

export function subscribeTxLog(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
