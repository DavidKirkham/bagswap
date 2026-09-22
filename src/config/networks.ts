import { defineChain, getAddress, type Chain } from 'viem'
import registry from './networks.json'

export type SwapBackend = 'pulsex-v2' | 'lifi' | 'none'
export type LimitBackend = 'switch' | 'none'

export type QuoteToken = {
  address: string
  symbol: string
  name: string
  decimals: number
}

export type BagNetwork = {
  id: number
  key: string
  name: string
  nativeSymbol: string
  nativeName: string
  nativeDecimals: number
  rpcUrls: string[]
  explorerUrl: string
  explorerName: string
  multicall3: string
  wrappedNative: string | null
  tokenListUrl: string | null
  quoteToken?: QuoteToken | null
  dexScreenerSlug?: string | null
  swapBackend: SwapBackend
  limitOrders: LimitBackend
  featured: boolean
}

export const NETWORKS: BagNetwork[] = (registry as BagNetwork[]).map((net) => ({
  ...net,
  rpcUrls: net.rpcUrls.filter(Boolean),
  explorerUrl: net.explorerUrl.replace(/\/$/, ''),
  wrappedNative: net.wrappedNative ? getAddress(net.wrappedNative) : null,
  multicall3: getAddress(net.multicall3 as `0x${string}`),
  quoteToken: net.quoteToken
    ? { ...net.quoteToken, address: getAddress(net.quoteToken.address as `0x${string}`) }
    : null
}))

export const NETWORK_BY_ID = new Map(NETWORKS.map((net) => [net.id, net]))

export const DEFAULT_CHAIN_ID = 369

export function getNetwork(chainId?: number | null): BagNetwork {
  return (chainId != null && NETWORK_BY_ID.get(chainId)) || NETWORK_BY_ID.get(DEFAULT_CHAIN_ID)!
}

export function networkSupportsSwap(net: BagNetwork): boolean {
  return net.swapBackend !== 'none'
}

export function toViemChain(net: BagNetwork): Chain {
  return defineChain({
    id: net.id,
    name: net.name,
    nativeCurrency: {
      name: net.nativeName,
      symbol: net.nativeSymbol,
      decimals: net.nativeDecimals
    },
    rpcUrls: {
      default: { http: net.rpcUrls },
      public: { http: net.rpcUrls }
    },
    blockExplorers: net.explorerUrl
      ? { default: { name: net.explorerName, url: net.explorerUrl } }
      : undefined,
    contracts: {
      multicall3: { address: net.multicall3 as `0x${string}` }
    }
  })
}

export const VIEM_CHAINS: [Chain, ...Chain[]] = NETWORKS.map(toViemChain) as [Chain, ...Chain[]]

export function explorerAddressUrl(chainId: number, address: string): string {
  const net = getNetwork(chainId)
  return `${net.explorerUrl}/address/${address}`
}

export function explorerTxUrl(chainId: number, hash: string): string {
  const net = getNetwork(chainId)
  return `${net.explorerUrl}/tx/${hash}`
}

export function explorerTokenUrl(chainId: number, address: string): string {
  const net = getNetwork(chainId)
  return `${net.explorerUrl}/token/${address}`
}

export const SWAP_BACKEND_COUNTS = {
  total: NETWORKS.length,
  lifi: NETWORKS.filter((net) => net.swapBackend === 'lifi').length,
  pulsex: NETWORKS.filter((net) => net.swapBackend === 'pulsex-v2').length,
  none: NETWORKS.filter((net) => net.swapBackend === 'none').length,
  limit: NETWORKS.filter((net) => net.limitOrders === 'switch').length
}
