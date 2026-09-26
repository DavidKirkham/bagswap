/** Helpers shared by both Bridge directions (Ethereum → PulseChain and PulseChain → Ethereum). */
import { BRIDGE_DEST_CHAIN_ID, BRIDGE_SOURCE_CHAIN_ID, type BridgeAsset } from '@/config/bridge'
import { getNetwork } from '@/config/networks'
import { CURATED_TOKENS, nativeListed, type ListedToken } from '@/config/tokens'
import { formatTokenAmount } from '@/lib/bridge'

export const ETH_NETWORK = getNetwork(BRIDGE_SOURCE_CHAIN_ID)
export const PULSE_NETWORK = getNetwork(BRIDGE_DEST_CHAIN_ID)
/** "Practically unlimited" — the live limits are 500B per tx / 1T per day at verification time. */
const HUGE = 10n ** 9n

export function ethListed(asset: BridgeAsset): ListedToken {
  if (asset.ethAddress === null) return { ...nativeListed(ETH_NETWORK), logoURI: asset.logoURI }
  return {
    chainId: BRIDGE_SOURCE_CHAIN_ID,
    address: asset.ethAddress,
    symbol: asset.symbol,
    name: asset.name,
    decimals: asset.decimals,
    logoURI: asset.logoURI,
    source: 'curated'
  }
}

/** Ethereum WETH as a listed token (for "receive as WETH" on PulseChain → Ethereum). */
export function ethWethListed(asset: BridgeAsset): ListedToken {
  return {
    chainId: BRIDGE_SOURCE_CHAIN_ID,
    address: asset.ethBridgeToken,
    symbol: 'WETH',
    name: 'Wrapped Ether',
    decimals: 18,
    logoURI: asset.logoURI,
    source: 'curated'
  }
}

export function pulseListed(asset: BridgeAsset): ListedToken {
  const curated = CURATED_TOKENS.find((token) => token.address.toLowerCase() === asset.pulseAddress.toLowerCase())
  return (
    curated ?? {
      chainId: BRIDGE_DEST_CHAIN_ID,
      address: asset.pulseAddress,
      symbol: asset.pulseSymbol,
      name: asset.pulseName,
      decimals: asset.decimals,
      source: 'curated'
    }
  )
}

export function limitText(value: bigint, asset: BridgeAsset, symbol = asset.symbol): string {
  if (value >= HUGE * 10n ** BigInt(asset.decimals)) return 'No practical cap'
  return `${formatTokenAmount(value, asset.decimals)} ${symbol}`
}

export function isUserRejection(err: unknown): boolean {
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err)
  return /user rejected|user denied|rejected the request|UserRejectedRequestError/i.test(text)
}
