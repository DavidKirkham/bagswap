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
