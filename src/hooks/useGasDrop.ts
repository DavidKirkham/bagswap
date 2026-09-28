import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { GAS_DROP_API, mapClaimResponse, nextAttemptDue, type GasDropClaimResponse, type GasDropEntry, type GasDropStatusResponse } from '@/lib/gasDrop'
import { isForward, patchBridge, type PendingBridge, type StoredBridge } from '@/lib/bridgeStore'

const TICK_MS = 15_000

/**
 * Free gas is a bagswap.me web feature: the desktop app has no same-origin /api, so the
 * offer is hidden there (the bridge tx still carries the marker; nothing else changes).
 */
export function gasDropAvailableHere(): boolean {
  if (typeof window === 'undefined') return false
  if (window.bagswapDesktop?.isDesktop) return false
  return window.location.protocol === 'https:' || window.location.protocol === 'http:'
}

export function useGasDropStatus(recipient: string | null | undefined) {
  const available = gasDropAvailableHere()
  return useQuery<GasDropStatusResponse | null>({
    queryKey: ['gas-drop-status', recipient?.toLowerCase() ?? ''],
    enabled: available,
    staleTime: 30_000,
    retry: 1,
    queryFn: async () => {
      const qs = recipient ? `?recipient=${encodeURIComponent(recipient)}` : ''
      const res = await fetch(`${GAS_DROP_API.status}${qs}`, { headers: { Accept: 'application/json' } })
      if (!res.ok) return null
      return (await res.json()) as GasDropStatusResponse
    }
  })
}

/** Queue the bridge for the scheduled sweep. Fire-and-forget; the claim re-verifies everything. */
export function registerGasDrop(ethTxHash: string): void {
  void fetch(GAS_DROP_API.register, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ethTxHash }),
    keepalive: true
  }).catch(() => undefined)
}

/** Once a bridge has arrived, ask the server for its gas drop (with backoff). */
export function useGasDropClaims(bridges: StoredBridge[]) {
  const inFlight = useRef(new Set<string>())
  const due = bridges.filter(
    (b): b is PendingBridge & { gasDrop: GasDropEntry } => isForward(b) && b.status === 'arrived' && !!b.gasDrop && (b.gasDrop.status === 'registered' || b.gasDrop.status === 'waiting')
  )
  const dueKey = due.map((b) => b.ethTxHash).join(',')

  useEffect(() => {
    if (!dueKey || !gasDropAvailableHere()) return
    let cancelled = false
    const tick = () => {
      const now = Date.now()
      for (const item of due) {
        const key = item.ethTxHash.toLowerCase()
        if (inFlight.current.has(key) || !nextAttemptDue(item.gasDrop, now)) continue
        inFlight.current.add(key)
        fetch(GAS_DROP_API.claim, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ethTxHash: item.ethTxHash })
        })
          .then(async (res) => (await res.json()) as GasDropClaimResponse)
          .then((res) => {
            if (!cancelled && res && typeof res === 'object' && 'status' in res) {
              patchBridge(item.ethTxHash, { gasDrop: mapClaimResponse(item.gasDrop, res, Date.now()) })
            }
          })
          .catch(() => {
            if (!cancelled) {
              patchBridge(item.ethTxHash, {
                gasDrop: { ...item.gasDrop, status: 'waiting', checkedAt: Date.now(), attempts: (item.gasDrop.attempts ?? 0) + 1 }
              })
            }
          })
          .finally(() => inFlight.current.delete(key))
      }
    }
    tick()
    const id = window.setInterval(tick, TICK_MS)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dueKey, bridges])
}
