export type LocalTx = {
  hash: `0x${string}`
  kind: 'swap' | 'approve' | 'wrap' | 'limit' | 'limit-cancel' | 'add-liquidity' | 'remove-liquidity'
  summary: string
  at: number
}

const KEY = 'bagswap.activity'
const listeners = new Set<() => void>()

function read(): LocalTx[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as LocalTx[]
    return Array.isArray(parsed) ? parsed.slice(0, 40) : []
  } catch {
    return []
  }
}

export function listLocalTx(): LocalTx[] {
  return read()
}

export function recordLocalTx(entry: LocalTx) {
  const next = [entry, ...read().filter((item) => item.hash !== entry.hash)].slice(0, 40)
  localStorage.setItem(KEY, JSON.stringify(next))
  listeners.forEach((listener) => listener())
}

export function subscribeTxLog(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
