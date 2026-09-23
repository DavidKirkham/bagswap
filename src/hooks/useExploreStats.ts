import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { getNetwork } from '@/config/networks'
import type { ListedToken } from '@/config/tokens'
import { fetchExploreStats, type ExploreStatsBook } from '@/lib/exploreStats'

export function useExploreStats(chainId: number, tokens: ListedToken[]) {
  const network = getNetwork(chainId)
  const client = usePublicClient({ chainId })
  const key = tokens
    .map((token) => `${token.chainId}:${token.address.toLowerCase()}`)
    .join(',')

  return useQuery<ExploreStatsBook>({
    queryKey: ['explore-stats', chainId, key],
    queryFn: ({ signal }) =>
      fetchExploreStats({
        chainId,
        slug: network.dexScreenerSlug,
        wrappedNative: network.wrappedNative,
        tokens,
        client,
        signal
      }),
    enabled: tokens.length > 0,
    staleTime: 60_000,
    refetchInterval: 60_000
  })
}
