/**
 * Estimated USD under a swap amount.
 *
 * Prices come from the portfolio book (`fetchUsdPrices` / `useUsdPrices`):
 * DexScreener, then CoinGecko, then PulseChain WPLS spot. Native gas tokens
 * (PLS included) are quoted at the wrapped-native address. A missing quote
 * stays "—" — this module never fills in a price.
 */
import { parseTypedAmount } from './parseAmount.ts'
import { holdingValue, rawBalanceToNumber } from './portfolioValue.ts'

/** Hide the row when this side has no positive amount. */
export function swapSideFiatLabel(
  raw: bigint | null | undefined,
  decimals: number,
  priceUsd: number | null | undefined,
  pricesLoading: boolean,
  formatUsdValue: (usd: number) => string
): string | undefined {
  if (raw == null || raw <= 0n) return undefined
  const amount = rawBalanceToNumber(raw, decimals)
  if (amount == null || !(amount > 0)) return undefined
  if (priceUsd == null || !Number.isFinite(priceUsd) || !(priceUsd > 0)) {
    return pricesLoading ? '…' : '—'
  }
  const usd = holdingValue(amount, priceUsd)
  if (usd == null) return '—'
  return `~${formatUsdValue(usd)}`
}

/**
 * Raw units for one side of the market swap, matching what the field shows.
 * The independent side (and both sides of a wrap) follow the typed string.
 * The quoted side uses the trade, then a LI.FI output amount.
 */
export function swapSideRaw(args: {
  field: 'INPUT' | 'OUTPUT'
  side: 'pay' | 'receive'
  typed: string
  inputDecimals: number
  outputDecimals: number
  wrap: boolean
  tradeInputRaw?: bigint | null
  tradeOutputRaw?: bigint | null
  lifiOutputRaw?: bigint | null
}): bigint | null {
  const independent = args.side === 'pay' ? 'INPUT' : 'OUTPUT'
  const decimals = args.side === 'pay' ? args.inputDecimals : args.outputDecimals
  if (args.field === independent || args.wrap) {
    return parseTypedAmount(args.typed, decimals) ?? null
  }
  if (args.side === 'pay') return args.tradeInputRaw ?? null
  return args.tradeOutputRaw ?? args.lifiOutputRaw ?? null
}

export function quotientToBigInt(amount?: { quotient: { toString(): string } } | null): bigint | null {
  if (!amount) return null
  try {
    const raw = BigInt(amount.quotient.toString())
    return raw > 0n ? raw : null
  } catch {
    return null
  }
}

export function decimalStringToBigInt(value: string | null | undefined): bigint | null {
  if (!value || !/^\d+$/.test(value)) return null
  try {
    const raw = BigInt(value)
    return raw > 0n ? raw : null
  } catch {
    return null
  }
}
