/**
 * Trade discovery adapted from Uniswap Interface v2.6.5 hooks/Trades.ts
 * and constants BASES_TO_CHECK_TRADES_AGAINST.
 *
 * Changes: PulseX V2 factory + init code hash; pairs resolved via factory.getPair
 * then constructed with @uniswap/v2-sdk for bestTradeExactIn / ExactOut.
 */
import { Currency, CurrencyAmount, Percent, Token, TradeType } from '@uniswap/sdk-core'
import { Pair, Trade } from '@uniswap/v2-sdk'
import type { PublicClient } from 'viem'
import { zeroAddress } from 'viem'
import { FACTORY_ABI, PAIR_ABI } from '@/config/abis'
import { PULSEX_V2 } from '@/config/chain'
import { BASES_TO_CHECK_TRADES_AGAINST } from '@/config/tokens'
import { wrappedCurrency } from './currency'

export type BagTrade = Trade<Currency, Currency, TradeType.EXACT_INPUT | TradeType.EXACT_OUTPUT>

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

async function loadPairs(client: PublicClient, input: Token, output: Token): Promise<Pair[]> {
  const candidates = uniqueTokenPairs(input, output)
  const pairAddresses = await client.multicall({
    allowFailure: true,
    contracts: candidates.map(([tokenA, tokenB]) => ({
      address: PULSEX_V2.factory,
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
      // Pair constructor throws if CREATE2 address does not match; skip.
    }
  })

  return pairs
}

export async function bestTradeExactIn(
  client: PublicClient,
  amountIn: CurrencyAmount<Currency>,
  output: Currency
): Promise<BagTrade | undefined> {
  if (amountIn.equalTo(0)) return undefined
  const inputToken = wrappedCurrency(amountIn.currency)
  const outputToken = wrappedCurrency(output)
  if (inputToken.equals(outputToken)) return undefined
  const pairs = await loadPairs(client, inputToken, outputToken)
  if (pairs.length === 0) return undefined
  const trades = Trade.bestTradeExactIn(pairs, amountIn, output, { maxHops: 3, maxNumResults: 1 })
  return trades[0]
}

export async function bestTradeExactOut(
  client: PublicClient,
  input: Currency,
  amountOut: CurrencyAmount<Currency>
): Promise<BagTrade | undefined> {
  if (amountOut.equalTo(0)) return undefined
  const inputToken = wrappedCurrency(input)
  const outputToken = wrappedCurrency(amountOut.currency)
  if (inputToken.equals(outputToken)) return undefined
  const pairs = await loadPairs(client, inputToken, outputToken)
  if (pairs.length === 0) return undefined
  const trades = Trade.bestTradeExactOut(pairs, input, amountOut, { maxHops: 3, maxNumResults: 1 })
  return trades[0]
}

export function priceImpactWarning(impact?: Percent): 'none' | 'low' | 'medium' | 'high' | 'blocked' {
  if (!impact) return 'none'
  const bips = Number(impact.multiply(10000).toFixed(0))
  if (bips >= 1500) return 'blocked'
  if (bips >= 500) return 'high'
  if (bips >= 300) return 'medium'
  if (bips >= 100) return 'low'
  return 'none'
}

export function routeLabel(trade: BagTrade): string {
  return trade.route.path.map((token) => token.symbol ?? token.address.slice(0, 4)).join(' → ')
}
