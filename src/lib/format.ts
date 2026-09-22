import { Currency, CurrencyAmount, Percent, Price } from '@uniswap/sdk-core'

export function formatAmount(amount?: CurrencyAmount<Currency>, digits = 6): string {
  if (!amount) return '0'
  const value = Number(amount.toExact())
  if (!Number.isFinite(value)) return amount.toSignificant(digits)
  if (value === 0) return '0'
  if (value < 0.000001) return amount.toSignificant(2)
  return amount.toSignificant(digits)
}

export function formatPrice(price?: Price<Currency, Currency>): string {
  if (!price || price.denominator.toString() === '0') return '—'
  try {
    return price.toSignificant(6)
  } catch {
    return '—'
  }
}

export function formatPercent(percent?: Percent): string {
  if (!percent) return '—'
  try {
    return `${percent.toFixed(2)}%`
  } catch {
    return '—'
  }
}

export function parseTypedAmount(value: string, decimals: number): bigint | undefined {
  const cleaned = value.trim()
  if (!cleaned || cleaned === '.') return undefined
  if (!/^\d*\.?\d*$/.test(cleaned)) return undefined
  const [whole = '0', fraction = ''] = cleaned.split('.')
  const frac = fraction.slice(0, decimals).padEnd(decimals, '0')
  try {
    return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(frac || '0')
  } catch {
    return undefined
  }
}

export function formatRawAmount(value: bigint, decimals: number, digits = 6): string {
  if (value === 0n) return '0'
  const base = 10n ** BigInt(decimals)
  const whole = value / base
  const frac = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  const text = frac ? `${whole}.${frac}` : whole.toString()
  const num = Number(text)
  if (!Number.isFinite(num)) return text
  if (num > 0 && num < 1 / 10 ** digits) return text
  return num.toLocaleString(undefined, { maximumFractionDigits: digits })
}

/** minAmountOut from a human limit price: tokenOut per 1 tokenIn. */
export function minOutFromLimitPrice(
  amountIn: bigint,
  price: string,
  decimalsIn: number,
  decimalsOut: number
): bigint | undefined {
  const priceRaw = parseTypedAmount(price, decimalsOut)
  if (priceRaw === undefined) return undefined
  const scaleIn = 10n ** BigInt(decimalsIn)
  return (amountIn * priceRaw) / scaleIn
}

export function limitPriceFromAmounts(
  amountIn: bigint,
  amountOut: bigint,
  decimalsIn: number,
  decimalsOut: number
): string {
  if (amountIn === 0n) return ''
  const scaled = (amountOut * 10n ** BigInt(decimalsIn) * 10n ** 18n) / amountIn / 10n ** BigInt(decimalsOut)
  return formatRawAmount(scaled, 18, 8).replace(/,/g, '')
}
