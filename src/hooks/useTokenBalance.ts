import { useMemo, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Currency } from '@uniswap/sdk-core'
import { isAddress, type PublicClient } from 'viem'
import { useAccount, useBalance, usePublicClient, useReadContract } from 'wagmi'
import { ERC20_ABI } from '@/config/abis'
import { currencyKey, isNativeListed, type ListedToken } from '@/config/tokens'
import { formatRawAmount } from '@/lib/format'

/** Multicall chunk size — keeps each eth_call under typical public-RPC gas caps. */
const BALANCE_CHUNK = 64
const BALANCE_PARALLEL = 3

export type ListedBalanceStatus = 'ready' | 'error' | 'loading'

export type ListedBalance = {
  value: bigint
  formatted: string
  status: ListedBalanceStatus
}

export function useCurrencyBalance(currency?: Currency, chainId?: number) {
  const { address } = useAccount()
  const id = chainId ?? currency?.chainId
  const nativeEnabled = Boolean(address && currency?.isNative && id)
  const tokenEnabled = Boolean(address && currency && !currency.isNative && id)
  const native = useBalance({
    address,
    chainId: id,
    query: { enabled: nativeEnabled }
  })
  const token = useReadContract({
    address: currency && !currency.isNative ? (currency.wrapped.address as `0x${string}`) : undefined,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: id,
    query: { enabled: tokenEnabled }
  })

  if (!currency) return { value: 0n, formatted: '0', isLoading: false, isError: false, refetch: () => undefined }
  if (currency.isNative) {
    return {
      value: native.data?.value ?? 0n,
      formatted: native.data?.formatted ?? '0',
      isLoading: nativeEnabled && native.data == null && !native.isError,
      isError: nativeEnabled && native.isError,
      refetch: native.refetch
    }
  }
  return {
    value: token.data ?? 0n,
    formatted: token.data != null ? formatUnitsLoose(token.data, currency.decimals) : '0',
    isLoading: tokenEnabled && token.data == null && !token.isError,
    isError: tokenEnabled && token.isError,
    refetch: token.refetch
  }
}

function formatUnitsLoose(value: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals)
  const whole = value / base
  const frac = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : whole.toString()
}

function safeDecimals(decimals: number): number {
  if (!Number.isFinite(decimals)) return 18
  return Math.max(0, Math.min(255, Math.floor(decimals)))
}

function formatBalance(value: bigint, decimals: number): string {
  return formatRawAmount(value, safeDecimals(decimals))
}

/**
 * One multicall (chunked) for every listed ERC-20, plus the native balance.
 * `null` means the call failed — callers must not treat that as a zero balance.
 */
export async function readErc20Balances(
  client: PublicClient,
  owner: `0x${string}`,
  tokens: ListedToken[]
): Promise<Record<string, bigint | null>> {
  const out: Record<string, bigint | null> = {}
  const chunks: ListedToken[][] = []
  for (let index = 0; index < tokens.length; index += BALANCE_CHUNK) {
    chunks.push(tokens.slice(index, index + BALANCE_CHUNK))
  }

  let cursor = 0
  async function worker() {
    while (cursor < chunks.length) {
      const slice = chunks[cursor++]
      if (!slice) continue
      try {
        const results = await client.multicall({
          allowFailure: true,
          contracts: slice.map((token) => ({
            address: token.address as `0x${string}`,
            abi: ERC20_ABI,
            functionName: 'balanceOf' as const,
            args: [owner] as const
          }))
        })
        results.forEach((result, index) => {
          const token = slice[index]
          if (!token) return
          const value = result.status === 'success' && typeof result.result === 'bigint' ? result.result : null
          out[currencyKey(token)] = value
        })
      } catch {
        slice.forEach((token) => {
          out[currencyKey(token)] = null
        })
      }
    }
  }

  const workers = Math.min(BALANCE_PARALLEL, chunks.length)
  if (workers > 0) await Promise.all(Array.from({ length: workers }, () => worker()))
  return out
}

/**
 * Balances for a token picker. Disabled when the wallet is disconnected so the
 * UI never invents amounts. Native currency (PLS on PulseChain, or the chain's
 * native coin) is read with the wallet balance hook; ERC-20s share one multicall.
 * `live` refreshes on an interval while the picker is open.
 */
export function useListedBalances(tokens: ListedToken[], chainId: number, enabled: boolean, live = false) {
  const { address, isConnected } = useAccount()
  const client = usePublicClient({ chainId })
  const active = Boolean(enabled && isConnected && address && chainId)
  const refreshMs = live && active ? 20_000 : false

  const erc20s = useMemo(() => {
    const seen = new Set<string>()
    const out: ListedToken[] = []
    for (const token of tokens) {
      if (isNativeListed(token) || !isAddress(token.address)) continue
      const key = currencyKey(token)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(token)
    }
    return out
  }, [tokens])

  const balanceKey = useMemo(
    () => erc20s.map((token) => `${token.chainId}:${token.address.toLowerCase()}`).join('|'),
    [erc20s]
  )

  const nativeBal = useBalance({
    address,
    chainId,
    query: {
      enabled: active,
      staleTime: 15_000,
      refetchInterval: refreshMs
    }
  })

  const erc20Query = useQuery({
    queryKey: ['listed-balances', chainId, address, balanceKey],
    enabled: active && erc20s.length > 0 && client != null,
    staleTime: 15_000,
    refetchInterval: refreshMs,
    queryFn: () => {
      if (!client || !address) throw new Error('Wallet balances are unavailable.')
      return readErc20Balances(client, address, erc20s)
    }
  })

  const cacheRef = useRef<{ scope: string; values: Record<string, bigint | null> }>({ scope: '', values: {} })

  return useMemo(() => {
    const balances = new Map<string, ListedBalance>()
    if (!active || !address) return { balances, connected: false as const }

    const scope = `${chainId}:${address.toLowerCase()}`
    if (erc20Query.data) {
      if (cacheRef.current.scope !== scope) cacheRef.current = { scope, values: { ...erc20Query.data } }
      else cacheRef.current.values = { ...cacheRef.current.values, ...erc20Query.data }
    }
    const cached = cacheRef.current.scope === scope ? cacheRef.current.values : undefined

    const nativeReady = nativeBal.data != null
    const nativeStatus: ListedBalance =
      !nativeReady && nativeBal.isError
        ? { value: 0n, formatted: '', status: 'error' }
        : !nativeReady
          ? { value: 0n, formatted: '', status: 'loading' }
          : {
              value: nativeBal.data?.value ?? 0n,
              formatted: formatBalance(nativeBal.data?.value ?? 0n, nativeBal.data?.decimals ?? 18),
              status: 'ready'
            }

    const fresh = erc20Query.data

    for (const token of tokens) {
      const key = currencyKey(token)
      if (isNativeListed(token)) {
        balances.set(key, {
          ...nativeStatus,
          formatted: nativeStatus.status === 'ready' ? formatBalance(nativeStatus.value, token.decimals) : ''
        })
        continue
      }
      if (!isAddress(token.address)) {
        balances.set(key, { value: 0n, formatted: '', status: 'error' })
        continue
      }
      const hasFresh = fresh != null && Object.prototype.hasOwnProperty.call(fresh, key)
      const hasCached = cached != null && Object.prototype.hasOwnProperty.call(cached, key)
      if (!hasFresh && !hasCached) {
        balances.set(key, {
          value: 0n,
          formatted: '',
          status: erc20s.length === 0 || erc20Query.isError ? 'error' : 'loading'
        })
        continue
      }
      const raw = hasFresh ? fresh?.[key] : cached?.[key]
      if (raw == null) {
        balances.set(key, { value: 0n, formatted: '', status: 'error' })
        continue
      }
      balances.set(key, { value: raw, formatted: formatBalance(raw, token.decimals), status: 'ready' })
    }

    return { balances, connected: true as const }
  }, [
    active,
    address,
    chainId,
    erc20Query.data,
    erc20Query.isError,
    erc20s.length,
    nativeBal.data,
    nativeBal.isError,
    tokens
  ])
}
