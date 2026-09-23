/**
 * Token rows for Explore, aligned with Uniswap Explore → Tokens:
 * price, 1h change, 1d change, FDV, and volume.
 *
 * DexScreener `latest/dex/tokens` (same endpoint as USD prices) supplies the
 * figures. That response includes at most 30 pairs, with changes of m5 / h1 /
 * h6 / h24 — not 1w, and not a sparkline. FDV is the token's fully diluted
 * value on the chosen pool, not pool TVL.
 *
 * Price, 1h, and 1d are taken only from a pool where this token is the base
 * asset (same pool choice as portfolio prices). A token that only shows up as
 * the quote keeps summed volume, and its USD price falls back through
 * CoinGecko / PulseX spot. Missing figures stay null and render as "—".
 */
import type { PublicClient } from 'viem'
import type { ListedToken } from '@/config/tokens'
import { fetchUsdPrices, pickPreferredBasePair, pricingAddress, type PriceSource } from '@/lib/prices'

export const EXPLORE_TOKEN_CAP = 100
const DEX_CONCURRENCY = 6

export type VolumeWindow = 'h1' | 'h24'

export type TokenMarketStats = {
  priceUsd: number | null
  change1h: number | null
  change1d: number | null
  fdvUsd: number | null
  volume1h: number | null
  volume1d: number | null
  priceSource: PriceSource | null
}

export type ExploreStatsBook = {
  stats: Map<string, TokenMarketStats>
  fetchedAt: number
}

type ExplorePair = {
  chainId?: string
  dexId?: string
  pairAddress?: string
  priceUsd?: string
  priceChange?: { h1?: number; h24?: number }
  volume?: { h1?: number; h24?: number }
  liquidity?: { usd?: number }
  fdv?: number | null
  baseToken?: { address?: string }
  quoteToken?: { address?: string }
}

function parseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const num = Number(value)
    return Number.isFinite(num) ? num : null
  }
  return null
}

function positive(value: unknown): number | null {
  const num = parseNumber(value)
  return num != null && num > 0 ? num : null
}

export function statsFromPairs(
  pairs: ExplorePair[],
  address: string,
  slug?: string | null
): TokenMarketStats | null {
  const involved: ExplorePair[] = []
  const seen = new Set<string>()
  for (const pair of pairs) {
    if (slug && pair.chainId && pair.chainId !== slug) continue
    const base = pair.baseToken?.address?.toLowerCase()
    const quote = pair.quoteToken?.address?.toLowerCase()
    if (base !== address && quote !== address) continue
    const id = (pair.pairAddress || `${pair.dexId}:${base}:${quote}`).toLowerCase()
    if (seen.has(id)) continue
    seen.add(id)
    involved.push(pair)
  }
  if (involved.length === 0) return null

  const pricePair = pickPreferredBasePair(involved, address, slug)
  let fdv = positive(pricePair?.fdv)
  if (fdv == null) {
    const basePairs = involved
      .filter((pair) => pair.baseToken?.address?.toLowerCase() === address)
      .slice()
      .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))
    for (const pair of basePairs) {
      const next = positive(pair.fdv)
      if (next != null) {
        fdv = next
        break
      }
    }
  }

  let volume1h = 0
  let volume1d = 0
  let sawVolume = false
  for (const pair of involved) {
    const h1 = parseNumber(pair.volume?.h1)
    const h24 = parseNumber(pair.volume?.h24)
    if (h1 != null) {
      volume1h += Math.max(0, h1)
      sawVolume = true
    }
    if (h24 != null) {
      volume1d += Math.max(0, h24)
      sawVolume = true
    }
  }

  const priceUsd = positive(pricePair?.priceUsd)
  return {
    priceUsd,
    change1h: pricePair ? parseNumber(pricePair.priceChange?.h1) : null,
    change1d: pricePair ? parseNumber(pricePair.priceChange?.h24) : null,
    fdvUsd: fdv,
    volume1h: sawVolume ? volume1h : null,
    volume1d: sawVolume ? volume1d : null,
    priceSource: priceUsd != null ? 'dexscreener' : null
  }
}

async function mapPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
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

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

export async function fetchExploreStats(args: {
  chainId: number
  slug?: string | null
  wrappedNative: string | null
  tokens: ListedToken[]
  client?: PublicClient | null
  signal?: AbortSignal
}): Promise<ExploreStatsBook> {
  const wrapped = args.wrappedNative ? args.wrappedNative.toLowerCase() : null
  const capped = args.tokens.slice(0, EXPLORE_TOKEN_CAP)
  const addresses = [
    ...new Set(
      capped.map((token) => pricingAddress(token, wrapped)).filter((addr): addr is string => Boolean(addr))
    )
  ]
  const stats = new Map<string, TokenMarketStats>()

  if (args.slug && addresses.length > 0) {
    await mapPool(addresses, DEX_CONCURRENCY, async (address) => {
      if (args.signal?.aborted) return
      const json = await fetchJson<{ pairs?: ExplorePair[] }>(
        `https://api.dexscreener.com/latest/dex/tokens/${address}`,
        args.signal
      )
      const row = statsFromPairs(json?.pairs ?? [], address, args.slug)
      if (row) stats.set(address, row)
    })
  }

  if (args.signal?.aborted) return { stats, fetchedAt: Date.now() }

  const missing = capped.filter((token) => {
    const addr = pricingAddress(token, wrapped)
    return Boolean(addr && stats.get(addr)?.priceUsd == null)
  })
  if (missing.length > 0) {
    const book = await fetchUsdPrices({
      chainId: args.chainId,
      slug: args.slug,
      wrappedNative: args.wrappedNative,
      tokens: missing,
      client: args.client,
      skipDexScreener: true
    })
    for (const [address, quote] of book.quotes) {
      if (quote.usd == null) continue
      const prev = stats.get(address)
      if (prev?.priceUsd != null) continue
      stats.set(address, {
        priceUsd: quote.usd,
        change1h: prev?.change1h ?? null,
        change1d: prev?.change1d ?? null,
        fdvUsd: prev?.fdvUsd ?? null,
        volume1h: prev?.volume1h ?? null,
        volume1d: prev?.volume1d ?? null,
        priceSource: quote.source
      })
    }
  }

  return { stats, fetchedAt: Date.now() }
}
