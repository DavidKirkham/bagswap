/**
 * Portfolio row values and the header total.
 *
 * Balances are valued from raw units. The balance column is a locale string
 * (`1,250` / `1.250`), and `Number()` of that string is NaN, which used to
 * drop every holding at or above 1,000 tokens from the USD and PLS totals
 * while the row stayed on screen.
 *
 * A row with a finite quote is included. A row with a balance but no quote
 * stays in the list and contributes nothing (null) — the header marks that
 * total partial.
 */
import { formatUnits } from 'viem'

function safeDecimals(decimals: number): number {
  if (!Number.isFinite(decimals)) return 18
  return Math.max(0, Math.min(255, Math.floor(decimals)))
}

/** Human token amount. Returns null only when the amount is not a finite number. */
export function rawBalanceToNumber(value: bigint, decimals: number): number | null {
  let text: string
  try {
    text = formatUnits(value, safeDecimals(decimals))
  } catch {
    return null
  }
  const amount = Number(text)
  return Number.isFinite(amount) ? amount : null
}

export function holdingValue(amount: number | null, price: number | null): number | null {
  if (amount == null || price == null) return null
  if (!Number.isFinite(amount) || !Number.isFinite(price)) return null
  const value = amount * price
  return Number.isFinite(value) ? value : null
}

/** USD and native-quote value of one listed holding (PLS or any ERC-20). */
export function valueHolding(
  balance: bigint,
  decimals: number,
  priceUsd: number | null,
  priceNative: number | null
): { usd: number | null; native: number | null } {
  const amount = rawBalanceToNumber(balance, decimals)
  return {
    usd: holdingValue(amount, priceUsd),
    native: holdingValue(amount, priceNative)
  }
}

export type HoldingTotal = {
  total: number
  priced: number
  unpriced: number
  partial: boolean
}

/**
 * Header total for one column. Pass the value already computed for each
 * visible row (`null` = shown, but no quote). The total is the sum of those
 * values — it does not re-filter curated, verified, or large balances.
 */
export function sumHoldingValues(values: ReadonlyArray<number | null>): HoldingTotal {
  let total = 0
  let priced = 0
  let unpriced = 0
  for (const value of values) {
    if (value == null || !Number.isFinite(value)) {
      unpriced += 1
      continue
    }
    total += value
    priced += 1
  }
  return { total, priced, unpriced, partial: priced > 0 && unpriced > 0 }
}
