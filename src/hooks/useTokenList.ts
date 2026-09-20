import { useEffect, useMemo, useState } from 'react'
import { getAddress, isAddress } from 'viem'
import { usePublicClient } from 'wagmi'
import { ERC20_ABI } from '@/config/abis'
import { PULSECHAIN_ID } from '@/config/chain'
import { CURATED_TOKENS, type ListedToken, currencyKey } from '@/config/tokens'

const extraListUrl = import.meta.env.VITE_TOKEN_LIST_URL?.trim()

function mergeLists(base: ListedToken[], extra: ListedToken[]): ListedToken[] {
  const map = new Map<string, ListedToken>()
  ;[...base, ...extra].forEach((token) => {
    if (token.chainId !== PULSECHAIN_ID) return
    map.set(currencyKey(token), token)
  })
  return [...map.values()]
}

export function useTokenList() {
  const [remote, setRemote] = useState<ListedToken[]>([])

  useEffect(() => {
    if (!extraListUrl) return
    let cancelled = false
    fetch(extraListUrl)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('token list fetch failed'))))
      .then((json: { tokens?: ListedToken[] }) => {
        if (cancelled || !Array.isArray(json.tokens)) return
        setRemote(
          json.tokens.filter(
            (token) => token.chainId === PULSECHAIN_ID && isAddress(token.address) && token.symbol && token.decimals != null
          )
        )
      })
      .catch(() => {
        // Curated list still works offline / if the remote list is unavailable.
      })
    return () => {
      cancelled = true
    }
  }, [])

  const tokens = useMemo(() => mergeLists(CURATED_TOKENS, remote), [remote])
  return tokens
}

export function useImportedToken(query: string) {
  const client = usePublicClient()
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
          chainId: PULSECHAIN_ID,
          address,
          symbol,
          name,
          decimals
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
  }, [client, query])

  return { token, loading }
}
