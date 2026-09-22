import { useCallback, useEffect, useState } from 'react'
import { usePublicClient } from 'wagmi'
import type { ListedToken } from '@/config/tokens'
import { discoverLpPositions, type LpPosition } from '@/lib/positions'

export function useLpPositions(owner: `0x${string}` | undefined, listed: ListedToken[]) {
  const client = usePublicClient({ chainId: 369 })
  const [positions, setPositions] = useState<LpPosition[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  const refetch = useCallback(() => setTick((value) => value + 1), [])

  useEffect(() => {
    if (!owner || !client) {
      setPositions([])
      setError(null)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    void discoverLpPositions(client, owner, listed)
      .then((next) => {
        if (!cancelled) setPositions(next)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setPositions([])
        setError(err instanceof Error ? err.message : 'Could not load LP positions')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [owner, client, listed, tick])

  return { positions, loading, error, refetch }
}
