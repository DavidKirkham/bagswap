import type { PublicClient } from 'viem'
import { zeroAddress } from 'viem'
import { FACTORY_ABI } from '@/config/abis'
import { PULSEX_V2 } from '@/config/chain'
import { wrappedCurrency } from './currency'
import type { Currency } from '@uniswap/sdk-core'

export type DexPairStats = {
  pairAddress: string
  priceUsd?: string
  priceNative?: string
  volume24h?: number
  liquidityUsd?: number
  priceChange24h?: number
  url?: string
}

export async function getFactoryPairAddress(
  client: PublicClient,
  factory: `0x${string}`,
  tokenA: `0x${string}`,
  tokenB: `0x${string}`
): Promise<`0x${string}` | null> {
  if (tokenA.toLowerCase() === tokenB.toLowerCase()) return null
  const pair = await client.readContract({
    address: factory,
    abi: FACTORY_ABI,
    functionName: 'getPair',
    args: [tokenA, tokenB]
  })
  if (!pair || pair === zeroAddress) return null
  return pair
}

export async function getPulseXPairAddress(
  client: PublicClient,
  tokenA: `0x${string}`,
  tokenB: `0x${string}`
): Promise<`0x${string}` | null> {
  return getFactoryPairAddress(client, PULSEX_V2.factory, tokenA, tokenB)
}

export function wrappedAddress(currency: Currency): `0x${string}` {
  return wrappedCurrency(currency).address as `0x${string}`
}

export function dexScreenerEmbed(pair: string, slug = 'pulsechain'): string {
  return `https://dexscreener.com/${slug}/${pair}?embed=1&theme=dark&trades=0&info=0`
}

export function geckoTerminalEmbed(pair: string): string {
  return `https://www.geckoterminal.com/pulsechain/pools/${pair}?embed=1&info=0&swaps=0`
}

export async function fetchDexScreenerForToken(address: string, slug?: string | null): Promise<DexPairStats | null> {
  try {
    const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${address}`)
    if (!res.ok) return null
    const json = (await res.json()) as {
      pairs?: Array<{
        chainId?: string
        pairAddress?: string
        url?: string
        priceUsd?: string
        priceNative?: string
        volume?: { h24?: number }
        liquidity?: { usd?: number }
        priceChange?: { h24?: number }
        dexId?: string
      }>
    }
    const pairs = (json.pairs ?? []).filter((pair) => (slug ? pair.chainId === slug : true))
    const preferred =
      pairs.find((pair) => pair.dexId === 'pulsex') ||
      pairs.find((pair) => pair.dexId === 'pulsex-v2') ||
      pairs[0]
    if (!preferred?.pairAddress) return null
    return {
      pairAddress: preferred.pairAddress,
      priceUsd: preferred.priceUsd,
      priceNative: preferred.priceNative,
      volume24h: preferred.volume?.h24,
      liquidityUsd: preferred.liquidity?.usd,
      priceChange24h: preferred.priceChange?.h24,
      url: preferred.url
    }
  } catch {
    return null
  }
}
