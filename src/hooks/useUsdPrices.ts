import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { getNetwork } from '@/config/networks'
import type { ListedToken } from '@/config/tokens'
import { fetchUsdPrices, type PriceBook } from '@/lib/prices'

export function useUsdPrices(chainId: number, tokens: ListedToken[], enabled: boolean) {
  const network = getNetwork(chainId)
  const client = usePublicClient({ chainId })
  const key = tokens
    .map((token) => `${token.chainId}:${token.address.toLowerCase()}`)
    .sort()
    .join(',')

  return useQuery<PriceBook>({
    queryKey: ['usd-prices', chainId, key],
    queryFn: () =>
      fetchUsdPrices({
        chainId,
        slug: network.dexScreenerSlug,
        wrappedNative: network.wrappedNative,
        tokens,
        client
      }),
    enabled: enabled && tokens.length > 0 && (chainId !== 369 || client != null),
    staleTime: 60_000,
    refetchInterval: 60_000
  })
}
