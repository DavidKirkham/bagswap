/**
 * Public USD quotes for portfolio totals.
 *
 * Source order (never invent a number):
 *  1. DexScreener `latest/dex/tokens/{address}` — token as pair *base*,
 *     highest-liquidity pair on the chain slug (fetched per-token so a
 *     WPLS mega-batch cannot starve thinner names).
 *  2. CoinGecko `simple/price` (native) and `simple/token_price` (one
 *     contract per call on the free API).
 *  3. PulseChain only: spot vs WPLS on PulseX / 9inch / SparkSwap,
 *     converted with a WPLS USD already obtained from (1) or (2).
 *     Thin pools (< 0.1 WPLS) are skipped. No pair → no price.
 *
 * Missing quotes stay null and must render as "—".
 */
import type { PublicClient } from 'viem'
import { isAddress, zeroAddress } from 'viem'
import { FACTORY_ABI, PAIR_ABI } from '@/config/abis'
import { WPLS_ADDRESS } from '@/config/chain'
import { isNativeListed, type ListedToken } from '@/config/tokens'
import { PULSE_VENUES } from '@/config/venues'

export type PriceSource = 'dexscreener' | 'coingecko' | 'onchain'

export type TokenQuote = {
  usd: number | null
  native: number | null
  source: PriceSource | null
}

export type PriceBook = {
  quotes: Map<string, TokenQuote>
  fetchedAt: number
}

const MIN_WPLS_RESERVE = 10n ** 17n // 0.1 WPLS
const CG_TOKEN_CAP = 12
const DEX_CONCURRENCY = 6

/** CoinGecko asset-platform ids. Unknown chains skip the CG token fallback. */
const COINGECKO_PLATFORM: Record<number, string> = {
  1: 'ethereum',
  10: 'optimistic-ethereum',
  25: 'cronos',
  56: 'binance-smart-chain',
  100: 'xdai',
  122: 'fuse',
  137: 'polygon-pos',
  146: 'sonic',
  204: 'opbnb',
  250: 'fantom',
  252: 'fraxtal',
  324: 'zksync',
  369: 'pulsechain',
  1088: 'metis-andromeda',
  1101: 'polygon-zkevm',
  1329: 'sei-v2',
  5000: 'mantle',
  8453: 'base',
  34443: 'mode',
  42161: 'arbitrum-one',
  42220: 'celo',
  43114: 'avalanche',
  59144: 'linea',
  80094: 'berachain',
  81457: 'blast',
  534352: 'scroll'
}

/** CoinGecko coin ids for native gas tokens. */
const COINGECKO_NATIVE: Record<number, string> = {
  1: 'ethereum',
  10: 'ethereum',
  25: 'crypto-com-chain',
  56: 'binancecoin',
  100: 'xdai',
  122: 'fuse-network-token',
  137: 'matic-network',
  146: 'sonic-3',
  204: 'binancecoin',
  250: 'fantom',
  324: 'ethereum',
  369: 'pulsechain',
  1088: 'metis-token',
  1101: 'ethereum',
  5000: 'mantle',
  8453: 'ethereum',
  34443: 'ethereum',
  42161: 'ethereum',
  42220: 'celo',
  43114: 'avalanche-2',
  59144: 'ethereum',
  80094: 'berachain-bera',
  81457: 'ethereum',
  534352: 'ethereum'
}

const PREFERRED_DEX = new Set([
  'pulsex',
  'pulsex-v2',
  '9inch',
  'sparkswap',
  'uniswap',
  'uniswapv3',
  'pancakeswap',
  'sushiswap',
  'camelot',
  'aerodrome',
  'velodrome',
  'quickswap',
  'traderjoe',
  'spookyswap'
])

type DexPair = {
  chainId?: string
  dexId?: string
  priceUsd?: string
  priceNative?: string
  liquidity?: { usd?: number }
  baseToken?: { address?: string }
}

type DexPairBase = {
  chainId?: string
  dexId?: string
  liquidity?: { usd?: number }
  baseToken?: { address?: string }
}

/** Highest-liquidity pool on `slug` where `address` is the base token. Preferred venues win ties. */
export function pickPreferredBasePair<T extends DexPairBase>(
  pairs: T[],
  address: string,
  slug?: string | null
): T | null {
  const onChain = pairs.filter((pair) => {
    if (slug && pair.chainId && pair.chainId !== slug) return false
    return pair.baseToken?.address?.toLowerCase() === address
  })
  if (onChain.length === 0) return null
  const preferred = onChain.filter((pair) => pair.dexId && PREFERRED_DEX.has(pair.dexId))
  const pool = preferred.length > 0 ? preferred : onChain
  return pool.slice().sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0] ?? null
}

async function poolMap<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let index = 0
  async function run() {
    while (index < items.length) {
      const current = index
      index += 1
      await worker(items[current])
    }
  }
  const n = Math.min(limit, items.length)
  await Promise.all(Array.from({ length: n }, () => run()))
}

function parsePositive(value: string | number | undefined | null): number | null {
  if (value == null || value === '') return null
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) && num > 0 ? num : null
}

export function pricingAddress(token: ListedToken, wrappedNative: string | null): string | null {
  if (isNativeListed(token)) return wrappedNative ? wrappedNative.toLowerCase() : null
  if (!isAddress(token.address)) return null
  return token.address.toLowerCase()
}

function mergeQuote(quotes: Map<string, TokenQuote>, address: string, next: TokenQuote) {
  const prev = quotes.get(address)
  if (!prev) {
    quotes.set(address, next)
    return
  }
  quotes.set(address, {
    usd: prev.usd ?? next.usd,
    native: prev.native ?? next.native,
    source: prev.usd != null ? prev.source : (next.source ?? prev.source)
  })
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' } })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

async function fillDexScreener(
  addresses: string[],
  slug: string | null | undefined,
  quotes: Map<string, TokenQuote>
) {
  await poolMap(addresses, DEX_CONCURRENCY, async (address) => {
    const json = await fetchJson<{ pairs?: DexPair[] }>(
      `https://api.dexscreener.com/latest/dex/tokens/${address}`
    )
    const pair = pickPreferredBasePair(json?.pairs ?? [], address, slug)
    if (!pair) return
    const usd = parsePositive(pair.priceUsd)
    const native = parsePositive(pair.priceNative)
    if (usd == null && native == null) return
    mergeQuote(quotes, address, { usd, native, source: 'dexscreener' })
  })
}

async function fillCoinGecko(
  chainId: number,
  wrappedNative: string | null,
  missing: string[],
  quotes: Map<string, TokenQuote>
) {
  const wrapped = wrappedNative?.toLowerCase() ?? null
  const nativeId = COINGECKO_NATIVE[chainId]
  if (nativeId && wrapped && quotes.get(wrapped)?.usd == null) {
    const json = await fetchJson<Record<string, { usd?: number }>>(
      `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(nativeId)}&vs_currencies=usd`
    )
    const usd = parsePositive(json?.[nativeId]?.usd)
    if (usd != null) mergeQuote(quotes, wrapped, { usd, native: 1, source: 'coingecko' })
  }

  const platform = COINGECKO_PLATFORM[chainId]
  const still = missing.filter((addr) => quotes.get(addr)?.usd == null).slice(0, CG_TOKEN_CAP)
  if (!platform || still.length === 0) return

  // Free CoinGecko currently allows one contract address per token_price call.
  for (const address of still) {
    const json = await fetchJson<Record<string, { usd?: number }>>(
      `https://api.coingecko.com/api/v3/simple/token_price/${platform}?contract_addresses=${address}&vs_currencies=usd`
    )
    const usd = parsePositive(json?.[address]?.usd ?? json?.[address.toLowerCase()]?.usd)
    if (usd == null) continue
    mergeQuote(quotes, address, { usd, native: quotes.get(address)?.native ?? null, source: 'coingecko' })
  }
}

async function fillPulseWplsSpot(
  client: PublicClient,
  missing: ListedToken[],
  wrappedNative: string,
  quotes: Map<string, TokenQuote>
) {
  const wplsUsd = quotes.get(wrappedNative)?.usd
  if (wplsUsd == null) return

  const targets = missing.filter((token) => {
    const addr = pricingAddress(token, wrappedNative)
    return addr && addr !== wrappedNative && isAddress(token.address)
  })
  if (targets.length === 0) return

  const jobs = targets.flatMap((token) =>
    PULSE_VENUES.map((venue) => ({
      token,
      venue,
      contract: {
        address: venue.factory,
        abi: FACTORY_ABI,
        functionName: 'getPair' as const,
        args: [token.address as `0x${string}`, WPLS_ADDRESS] as const
      }
    }))
  )

  const pairResults = await client.multicall({
    allowFailure: true,
    contracts: jobs.map((job) => job.contract)
  })

  const live: { token: ListedToken; pair: `0x${string}` }[] = []
  const seen = new Set<string>()
  pairResults.forEach((result, index) => {
    if (result.status !== 'success') return
    const pair = result.result
    if (!pair || pair === zeroAddress) return
    const token = jobs[index].token
    const key = `${token.address.toLowerCase()}:${pair.toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    live.push({ token, pair })
  })
  if (live.length === 0) return

  const meta = await client.multicall({
    allowFailure: true,
    contracts: live.flatMap(({ pair }) => [
      { address: pair, abi: PAIR_ABI, functionName: 'token0' as const },
      { address: pair, abi: PAIR_ABI, functionName: 'getReserves' as const }
    ])
  })

  const bestWpls = new Map<string, bigint>()
  live.forEach((entry, index) => {
    const token0Result = meta[index * 2]
    const reserveResult = meta[index * 2 + 1]
    if (token0Result.status !== 'success' || reserveResult.status !== 'success') return
    const token0 = (token0Result.result as string).toLowerCase()
    const [reserve0, reserve1] = reserveResult.result as readonly [bigint, bigint, number]
    const tokenAddr = entry.token.address.toLowerCase()
    const tokenIs0 = token0 === tokenAddr
    const tokenReserve = tokenIs0 ? reserve0 : reserve1
    const wplsReserve = tokenIs0 ? reserve1 : reserve0
    if (tokenReserve === 0n || wplsReserve < MIN_WPLS_RESERVE) return
    const prev = bestWpls.get(tokenAddr) ?? -1n
    if (wplsReserve <= prev) return
    bestWpls.set(tokenAddr, wplsReserve)
    const nativePrice = (Number(wplsReserve) / Number(tokenReserve)) * 10 ** (entry.token.decimals - 18)
    if (!Number.isFinite(nativePrice) || nativePrice <= 0) return
    const usd = nativePrice * wplsUsd
    if (!Number.isFinite(usd) || usd <= 0) return
    mergeQuote(quotes, tokenAddr, { usd, native: nativePrice, source: 'onchain' })
  })
}

export async function fetchUsdPrices(args: {
  chainId: number
  slug?: string | null
  wrappedNative: string | null
  tokens: ListedToken[]
  client?: PublicClient | null
  /** Explore already loaded DexScreener and only needs the CoinGecko / spot fallback. */
  skipDexScreener?: boolean
}): Promise<PriceBook> {
  const wrapped = args.wrappedNative ? args.wrappedNative.toLowerCase() : null
  const addresses = [
    ...new Set(
      args.tokens
        .map((token) => pricingAddress(token, wrapped))
        .filter((addr): addr is string => Boolean(addr))
    )
  ]
  const quotes = new Map<string, TokenQuote>()
  if (addresses.length === 0) return { quotes, fetchedAt: Date.now() }

  if (!args.skipDexScreener) {
    await fillDexScreener(addresses, args.slug, quotes)
  }
  const missingAfterDex = addresses.filter((addr) => quotes.get(addr)?.usd == null)
  if (missingAfterDex.length > 0) {
    await fillCoinGecko(args.chainId, wrapped, missingAfterDex, quotes)
  }

  if (args.chainId === 369 && args.client && wrapped) {
    const still = args.tokens.filter((token) => {
      const addr = pricingAddress(token, wrapped)
      return Boolean(addr && quotes.get(addr)?.usd == null)
    })
    if (still.length > 0) {
      await fillPulseWplsSpot(args.client, still, wrapped, quotes)
    }
  }

  if (wrapped && quotes.get(wrapped)?.usd != null && quotes.get(wrapped)?.native == null) {
    mergeQuote(quotes, wrapped, { usd: quotes.get(wrapped)!.usd, native: 1, source: quotes.get(wrapped)!.source })
  }

  return { quotes, fetchedAt: Date.now() }
}
