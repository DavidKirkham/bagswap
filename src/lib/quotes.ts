/**
 * Multi-venue constant-product quoting on PulseChain.
 * Each factory is searched independently (≤3 hops). The best output wins.
 */
import { Currency, CurrencyAmount, Percent, Token, TradeType } from '@uniswap/sdk-core'
import { Pair, Trade } from '@uniswap/v2-sdk'
import type { PublicClient } from 'viem'
import { zeroAddress } from 'viem'
import { FACTORY_ABI, PAIR_ABI } from '@/config/abis'
import { BASES_TO_CHECK_TRADES_AGAINST } from '@/config/tokens'
import { PULSE_VENUES, type PulseVenue } from '@/config/venues'
import { wrappedCurrency } from './currency'

export type BagTrade = Trade<Currency, Currency, TradeType.EXACT_INPUT | TradeType.EXACT_OUTPUT>

export type PulseQuote = {
  venue: PulseVenue
  trade: BagTrade
}

function pairKey(a: Token, b: Token): string {
  const [x, y] = a.sortsBefore(b) ? [a, b] : [b, a]
  return `${x.address.toLowerCase()}-${y.address.toLowerCase()}`
}

function uniqueTokenPairs(input: Token, output: Token): [Token, Token][] {
  const bases = BASES_TO_CHECK_TRADES_AGAINST
  const tokens = [input, output, ...bases]
  const seen = new Set<string>()
  const pairs: [Token, Token][] = []

  for (let i = 0; i < tokens.length; i += 1) {
    for (let j = i + 1; j < tokens.length; j += 1) {
      const a = tokens[i]
      const b = tokens[j]
      if (a.address.toLowerCase() === b.address.toLowerCase()) continue
      const key = pairKey(a, b)
      if (seen.has(key)) continue
      seen.add(key)
      pairs.push([a, b])
    }
  }
  return pairs
}

async function loadPairs(client: PublicClient, factory: `0x${string}`, input: Token, output: Token): Promise<Pair[]> {
  const candidates = uniqueTokenPairs(input, output)
  const pairAddresses = await client.multicall({
    allowFailure: true,
    contracts: candidates.map(([tokenA, tokenB]) => ({
      address: factory,
      abi: FACTORY_ABI,
      functionName: 'getPair' as const,
      args: [tokenA.address as `0x${string}`, tokenB.address as `0x${string}`]
    }))
  })

  const live: { tokenA: Token; tokenB: Token; pair: `0x${string}` }[] = []
  pairAddresses.forEach((result, index) => {
    if (result.status !== 'success') return
    const address = result.result
    if (!address || address === zeroAddress) return
    const [tokenA, tokenB] = candidates[index]
    live.push({ tokenA, tokenB, pair: address })
  })

  if (live.length === 0) return []

  const reserves = await client.multicall({
    allowFailure: true,
    contracts: live.flatMap(({ pair }) => [
      { address: pair, abi: PAIR_ABI, functionName: 'token0' as const },
      { address: pair, abi: PAIR_ABI, functionName: 'getReserves' as const }
    ])
  })

  const pairs: Pair[] = []
  live.forEach((entry, index) => {
    const token0Result = reserves[index * 2]
    const reserveResult = reserves[index * 2 + 1]
    if (token0Result.status !== 'success' || reserveResult.status !== 'success') return
    const token0Address = String(token0Result.result).toLowerCase()
    const [reserve0, reserve1] = reserveResult.result
    if (reserve0 === 0n || reserve1 === 0n) return

    const token0 = entry.tokenA.address.toLowerCase() === token0Address ? entry.tokenA : entry.tokenB
    const token1 = token0.equals(entry.tokenA) ? entry.tokenB : entry.tokenA
    if (token0.address.toLowerCase() !== token0Address) return

    try {
      pairs.push(
        new Pair(
          CurrencyAmount.fromRawAmount(token0, reserve0.toString()),
          CurrencyAmount.fromRawAmount(token1, reserve1.toString())
        )
      )
    } catch {
      // Pair constructor may throw on CREATE2 mismatch; reserves still unused — skip.
    }
  })

  return pairs
}

async function quoteVenue(
  client: PublicClient,
  venue: PulseVenue,
  amount: CurrencyAmount<Currency>,
  other: Currency,
  exactIn: boolean
): Promise<PulseQuote | undefined> {
  const inputToken = wrappedCurrency(exactIn ? amount.currency : other)
  const outputToken = wrappedCurrency(exactIn ? other : amount.currency)
  if (inputToken.equals(outputToken)) return undefined
  const pairs = await loadPairs(client, venue.factory, inputToken, outputToken)
  if (pairs.length === 0) return undefined
  const trades = exactIn
    ? Trade.bestTradeExactIn(pairs, amount, other, { maxHops: 3, maxNumResults: 1 })
    : Trade.bestTradeExactOut(pairs, other, amount, { maxHops: 3, maxNumResults: 1 })
  const trade = trades[0]
  if (!trade) return undefined
  return { venue, trade }
}

function isBetter(candidate: PulseQuote, current: PulseQuote, exactIn: boolean): boolean {
  const cand = BigInt((exactIn ? candidate.trade.outputAmount : candidate.trade.inputAmount).quotient.toString())
  const cur = BigInt((exactIn ? current.trade.outputAmount : current.trade.inputAmount).quotient.toString())
  return exactIn ? cand > cur : cand < cur
}

export async function quotePulseVenues(
  client: PublicClient,
  amount: CurrencyAmount<Currency>,
  other: Currency,
  exactIn: boolean
): Promise<{ best?: PulseQuote; alternatives: PulseQuote[] }> {
  if (amount.equalTo(0)) return { alternatives: [] }
  const settled = await Promise.allSettled(PULSE_VENUES.map((venue) => quoteVenue(client, venue, amount, other, exactIn)))
  const alternatives = settled
    .map((result) => (result.status === 'fulfilled' ? result.value : undefined))
    .filter((quote): quote is PulseQuote => Boolean(quote))

  let best: PulseQuote | undefined
  for (const quote of alternatives) {
    if (!best || isBetter(quote, best, exactIn)) best = quote
  }
  return { best, alternatives }
}

export async function bestTradeExactIn(
  client: PublicClient,
  amountIn: CurrencyAmount<Currency>,
  output: Currency
): Promise<BagTrade | undefined> {
  const { best } = await quotePulseVenues(client, amountIn, output, true)
  return best?.trade
}

export async function bestTradeExactOut(
  client: PublicClient,
  input: Currency,
  amountOut: CurrencyAmount<Currency>
): Promise<BagTrade | undefined> {
  const { best } = await quotePulseVenues(client, amountOut, input, false)
  return best?.trade
}

/**
 * Thin-pool / price-impact gates (basis points of Uniswap SDK Percent).
 * - caution (medium): ≥2% (200 bips) — warn before confirm
 * - strong (high): ≥5% (500 bips) — warn + type CONFIRM
 * - blocked: ≥15% (1500 bips) — same typed CONFIRM gate (expert/slippage unchanged)
 */
export function priceImpactWarning(impact?: Percent): 'none' | 'low' | 'medium' | 'high' | 'blocked' {
  if (!impact) return 'none'
  // Percent.toFixed() returns percentage points (0.60 for 0.60%). Do NOT use
  // impact.multiply(10000).toFixed() — multiply returns a Percent, and toFixed
  // multiplies by 100 again, inflating bips ~100× (0.60% looked like ≥5%).
  const pctPoints = Number(impact.toFixed(6))
  if (!Number.isFinite(pctPoints)) return 'none'
  const bips = Math.round(pctPoints * 100)
  if (bips >= 1500) return 'blocked' // ≥15%
  if (bips >= 500) return 'high' // ≥5% strong warning
  if (bips >= 200) return 'medium' // ≥2% caution
  if (bips >= 100) return 'low' // ≥1% mild notice
  return 'none'
}

export function hopLabel(trade: BagTrade): string {
  return trade.route.path.map((token) => token.symbol ?? token.address.slice(0, 4)).join(' → ')
}

export function routeLabel(trade: BagTrade, venue?: PulseVenue): string {
  const hops = hopLabel(trade)
  if (!venue) return hops
  const hopsCount = trade.route.path.length
  const kind = hopsCount > 2 ? 'multi-hop' : 'direct'
  return `via ${venue.name} (${kind}) · ${hops}`
}
