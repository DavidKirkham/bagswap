/**
 * USD value of a V2 LP position.
 *
 *   value = (lpBalance / totalSupply) × (reserve0 × price0 + reserve1 × price1)
 *
 * Each side is first converted to the owner's underlying token amount in raw
 * units (the same floor division `pooledAmount` / Remove Liquidity use), then
 * valued with the portfolio price book (`useUsdPrices`). Prices come from
 * DexScreener → CoinGecko → PulseX WPLS spot; this module never invents one.
 *
 * Missing prices: the app does not value one side ×2 anywhere, so neither do
 * we. If either side with a non-zero amount has no USD quote, the position
 * value is null and renders as "—". The per-token USD for the priced side is
 * still returned so the row can show it.
 */
import { holdingValue, rawBalanceToNumber, sumHoldingValues, type HoldingTotal } from './portfolioValue.ts'

export type LpValueInput = {
  lpBalance: bigint
  totalSupply: bigint
  reserve0: bigint
  reserve1: bigint
  decimals0: number
  decimals1: number
}

export type LpValuation = {
  /** Owner's share of reserve0 / reserve1, raw units. */
  amount0: bigint
  amount1: bigint
  /** USD of each underlying side; null when that side has no usable quote. */
  usd0: number | null
  usd1: number | null
  /** Whole position in USD; null unless every non-zero side is priced. */
  usd: number | null
}

/** Owner's share of one reserve (floor), matching `pooledAmount` in positions.ts. */
export function lpUnderlying(lpBalance: bigint, reserve: bigint, totalSupply: bigint): bigint {
  if (totalSupply <= 0n || lpBalance <= 0n || reserve <= 0n) return 0n
  return (lpBalance * reserve) / totalSupply
}

function usablePrice(price: number | null | undefined): number | null {
  if (price == null || !Number.isFinite(price) || !(price > 0)) return null
  return price
}

function sideUsd(amount: bigint, decimals: number, price: number | null | undefined): number | null {
  if (amount === 0n) return 0
  const usable = usablePrice(price)
  if (usable == null) return null
  return holdingValue(rawBalanceToNumber(amount, decimals), usable)
}

export function valueLpPosition(
  position: LpValueInput,
  price0Usd: number | null | undefined,
  price1Usd: number | null | undefined
): LpValuation {
  const amount0 = lpUnderlying(position.lpBalance, position.reserve0, position.totalSupply)
  const amount1 = lpUnderlying(position.lpBalance, position.reserve1, position.totalSupply)
  const usd0 = sideUsd(amount0, position.decimals0, price0Usd)
  const usd1 = sideUsd(amount1, position.decimals1, price1Usd)
  let usd: number | null = null
  if (usd0 != null && usd1 != null) {
    const sum = usd0 + usd1
    usd = Number.isFinite(sum) ? sum : null
  }
  return { amount0, amount1, usd0, usd1, usd }
}

/** Header total across positions — same partial semantics as the portfolio total. */
export function totalLpUsd(values: ReadonlyArray<number | null>): HoldingTotal {
  return sumHoldingValues(values)
}

/** Display text for a USD figure that may still be loading or unavailable. */
export function lpUsdLabel(
  usd: number | null | undefined,
  pricesLoading: boolean,
  formatUsdValue: (usd: number) => string
): string {
  if (usd == null || !Number.isFinite(usd)) return pricesLoading ? '…' : '—'
  return formatUsdValue(usd)
}
