import { useEffect, useState } from 'react'
import { useAccount, usePublicClient } from 'wagmi'
import type { ListedToken } from '@/config/tokens'
import { fetchRecentSwaps, type RecentSwap } from '@/lib/recentSwaps'
import { subscribeTxLog } from '@/lib/txLog'

export function useRecentSwaps(chainId: number, tokens: ListedToken[]) {
  const { address, isConnected } = useAccount()
  const client = usePublicClient({ chainId })
  const [swaps, setSwaps] = useState<RecentSwap[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => subscribeTxLog(() => setTick((n) => n + 1)), [])

  useEffect(() => {
    if (!isConnected || !address || !client) {
      setSwaps([])
      setLoading(false)
      setError(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    void fetchRecentSwaps({ client, chainId, account: address, tokens })
      .then((rows) => {
        if (!cancelled) setSwaps(rows)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load recent swaps')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [address, chainId, client, isConnected, tick, tokens])

  return { swaps, loading, error, connected: Boolean(isConnected && address) }
}
