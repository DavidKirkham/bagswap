import { useEffect, useMemo, useState } from 'react'
import { createPublicClient, fallback, getAddress, http, isAddress, type PublicClient } from 'viem'
import { usePublicClient } from 'wagmi'
import { ERC20_ABI } from '@/config/abis'
import { getNetwork, NETWORK_BY_ID, toViemChain } from '@/config/networks'
import {
  CURATED_TOKENS,
  ETHEREUM_CURATED_TOKENS,
  ETHEREUM_ID,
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
    const ethereumCurated = chainId === ETHEREUM_ID ? ETHEREUM_CURATED_TOKENS : []
    const pinned = new Set(ethereumCurated.map((token) => currencyKey(token)))
    const extras = pinned.size ? remote.filter((token) => !pinned.has(currencyKey(token))) : remote
    return mergeLists([...starter, ...ethereumCurated, ...curated, ...extras])
  }, [chainId, network, remote])
}

function fallbackPublicClient(chainId: number): PublicClient | null {
  const network = NETWORK_BY_ID.get(chainId)
  if (!network?.rpcUrls.length) return null
  return createPublicClient({
    chain: toViemChain(network),
    transport: fallback(
      network.rpcUrls.map((url) => http(url, { batch: true, timeout: 12_000 })),
      { rank: false }
    )
  })
}

export function useImportedToken(query: string, chainId: number) {
  const wagmiClient = usePublicClient({ chainId })
  const [token, setToken] = useState<ListedToken | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const trimmed = query.trim()
    if (!isAddress(trimmed, { strict: false })) {
      setToken(null)
      setLoading(false)
      setError(null)
      return
    }
    let address: `0x${string}`
    try {
      address = getAddress(trimmed.toLowerCase() as `0x${string}`)
    } catch {
      setToken(null)
      setLoading(false)
      setError('That value is not a valid token address.')
      return
    }
    const client = wagmiClient ?? fallbackPublicClient(chainId)
    if (!client) {
      setToken(null)
      setLoading(false)
      setError('No RPC is available to read that token on this network.')
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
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
          symbol: String(symbol),
          name: String(name),
          decimals: Number(decimals),
          source: 'imported'
        })
      })
      .catch(() => {
        if (cancelled) return
        setToken(null)
        setError('Could not read ERC-20 name, symbol, and decimals for that address.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [wagmiClient, query, chainId])

  return { token, loading, error }
}
