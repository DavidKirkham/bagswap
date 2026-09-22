import { useEffect, useMemo, useState } from 'react'
import { getAddress, isAddress } from 'viem'
import { usePublicClient } from 'wagmi'
import { ERC20_ABI } from '@/config/abis'
import { getNetwork } from '@/config/networks'
import {
  CURATED_TOKENS,
  currencyKey,
  nativeListed,
  wrappedListed,
  type ListedToken
} from '@/config/tokens'
import { fetchLiFiTokens } from '@/lib/lifi'

function mergeLists(base: ListedToken[]): ListedToken[] {
  const map = new Map<string, ListedToken>()
  base.forEach((token) => map.set(currencyKey(token), token))
  return [...map.values()]
}

export function useTokenList(chainId: number) {
  const network = getNetwork(chainId)
  const [remote, setRemote] = useState<ListedToken[]>([])

  useEffect(() => {
    let cancelled = false
    const extras: ListedToken[] = []

    async function load() {
      const jobs: Promise<void>[] = []
      if (network.tokenListUrl) {
        jobs.push(
          fetch(network.tokenListUrl)
            .then((res) => (res.ok ? res.json() : Promise.reject()))
            .then((json: { tokens?: ListedToken[] } | ListedToken[]) => {
              const tokens = Array.isArray(json) ? json : json.tokens
              if (!Array.isArray(tokens)) return
              extras.push(
                ...tokens
                  .filter(
                    (token) =>
                      (!token.chainId || token.chainId === chainId) &&
                      isAddress(token.address) &&
                      token.address.toLowerCase() !== '0x0000000000000000000000000000000000000000' &&
                      token.symbol &&
                      token.decimals != null &&
                      Number.isFinite(Number(token.decimals))
                  )
                  .map((token) => ({
                    ...token,
                    chainId,
                    address: getAddress(token.address),
                    decimals: Number(token.decimals),
                    source: 'list' as const
                  }))
                  .slice(0, 400)
              )
            })
            .catch(() => undefined)
        )
      }
      if (network.swapBackend === 'lifi') {
        jobs.push(
          fetchLiFiTokens(chainId)
            .then((tokens) => {
              extras.push(
                ...tokens
                  .filter((token) => token.address && token.address !== '0x0000000000000000000000000000000000000000')
                  .slice(0, 400)
                  .map((token) => ({
                    chainId,
                    address: getAddress(token.address as `0x${string}`),
                    symbol: token.symbol,
                    name: token.name,
                    decimals: token.decimals,
                    logoURI: token.logoURI,
                    source: 'aggregator' as const
                  }))
              )
            })
            .catch(() => undefined)
        )
      }
      await Promise.all(jobs)
      if (!cancelled) setRemote(extras)
    }

    setRemote([])
    void load()
    return () => {
      cancelled = true
    }
  }, [chainId, network.swapBackend, network.tokenListUrl])

  return useMemo(() => {
    const starter = [nativeListed(network)]
    const wrapped = wrappedListed(network)
    if (wrapped) starter.push(wrapped)
    const curated = chainId === 369 ? CURATED_TOKENS : []
    return mergeLists([...starter, ...curated, ...remote])
  }, [chainId, network, remote])
}

export function useImportedToken(query: string, chainId: number) {
  const client = usePublicClient({ chainId })
  const [token, setToken] = useState<ListedToken | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!isAddress(query) || !client) {
      setToken(null)
      return
    }
    const address = getAddress(query)
    let cancelled = false
    setLoading(true)
    Promise.all([
      client.readContract({ address, abi: ERC20_ABI, functionName: 'symbol' }),
      client.readContract({ address, abi: ERC20_ABI, functionName: 'name' }),
      client.readContract({ address, abi: ERC20_ABI, functionName: 'decimals' })
    ])
      .then(([symbol, name, decimals]) => {
        if (cancelled) return
        setToken({
          chainId,
          address,
          symbol,
          name,
          decimals,
          source: 'imported'
        })
      })
      .catch(() => {
        if (!cancelled) setToken(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [client, query, chainId])

  return { token, loading }
}
