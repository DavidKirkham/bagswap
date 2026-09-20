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
