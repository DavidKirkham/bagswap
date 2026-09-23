import { getAddress, isAddress } from 'viem'
import { PULSECHAIN_ID } from '@/config/chain'
import type { BagNetwork } from '@/config/networks'
import { CURATED_TOKENS, YBAC, nativeListed, type ListedToken } from '@/config/tokens'

/** Deep link used by the landing spotlight and share URLs. */
export const SWAP_PLS_YBAC_PATH = `/swap?chain=${PULSECHAIN_ID}&from=PLS&to=${YBAC.address}`

export function curatedYbac(): ListedToken {
  return CURATED_TOKENS.find((token) => token.address.toLowerCase() === YBAC.address.toLowerCase())!
}

export function resolveListedToken(
  tokens: ListedToken[],
  query: string | null | undefined,
  network: BagNetwork
): ListedToken | null {
  if (!query) return null
  const raw = query.trim()
  if (!raw) return null
  const lower = raw.toLowerCase()
  if (
    lower === 'native' ||
    lower === 'pls' ||
    lower === 'pulse' ||
    lower === network.nativeSymbol.toLowerCase()
  ) {
    return nativeListed(network)
  }
  if (isAddress(raw, { strict: false })) {
    let address: string
    try {
      address = getAddress(raw.toLowerCase() as `0x${string}`).toLowerCase()
    } catch {
      return null
    }
    const listed = tokens.find((token) => !token.isNative && token.address.toLowerCase() === address)
    if (listed) return listed
    if (network.id === PULSECHAIN_ID && address === YBAC.address.toLowerCase()) return curatedYbac()
    return null
  }
  const bySymbol = tokens.find((token) => token.symbol.toLowerCase() === lower)
  if (bySymbol) return bySymbol
  if (network.id === PULSECHAIN_ID && lower === 'ybac') return curatedYbac()
  return null
}

/** Token identity for share URLs: native symbol, or checksummed address when known. */
export function tokenShareParam(token: ListedToken, network: BagNetwork): string {
  if (token.isNative) return network.nativeSymbol
  try {
    return getAddress(token.address as `0x${string}`)
  } catch {
    return token.address
  }
}

/**
 * Build a shareable /swap deep link for the current pair + optional input amount.
 * Uses window.location.origin when available so desktop/web builds share the live host.
 */
export function buildSwapShareUrl(args: {
  chainId: number
  input: ListedToken
  output: ListedToken
  network: BagNetwork
  /** Exact-input amount as the user typed it (optional). */
  amount?: string
  origin?: string
}): string {
  const origin =
    args.origin ??
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')
  const params = new URLSearchParams()
  params.set('chain', String(args.chainId))
  params.set('from', tokenShareParam(args.input, args.network))
  params.set('to', tokenShareParam(args.output, args.network))
  const amount = args.amount?.trim()
  if (amount && /^\d*\.?\d+$/.test(amount) && Number(amount) > 0) {
    params.set('amount', amount)
  }
  const path = `/swap?${params.toString()}`
  return origin ? `${origin}${path}` : path
}

/** Parse optional amount query; ignore invalid / empty safely. */
export function parseShareAmount(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (!/^\d*\.?\d+$/.test(trimmed)) return null
  if (!(Number(trimmed) > 0)) return null
  // Cap length so a malicious URL cannot blow up the input field.
  if (trimmed.length > 40) return null
  return trimmed
}
