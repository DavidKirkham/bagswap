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

/** Fiat total — two cents when possible; never fabricates a number. */
export function formatUsd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  if (abs === 0) return '$0.00'
  if (abs < 0.01) return `$${value.toPrecision(2)}`
  return value.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
}

/** Large USD figures (FDV, volume) — $6.1B / $43.8M / $12.4K. Missing stays "—". */
export function formatUsdCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs === 0) return '$0'
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K']
  ]
  for (const [div, suffix] of units) {
    if (abs >= div) {
      const scaled = abs / div
      const digits = scaled >= 100 ? 0 : 1
      const text = scaled.toFixed(digits).replace(/\.0$/, '')
      return `${sign}$${text}${suffix}`
    }
  }
  return formatUsd(abs)
}

/** Signed percent for price changes. Zero is 0.00%; missing stays "—". */
export function formatSignedPercent(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(2)}%`
}

/** Per-token spot — extra digits for sub-dollar PulseChain prices. */
export function formatUsdPrice(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  if (abs === 0) return '$0.00'
  if (abs < 0.0000001) return `$${value.toExponential(2)}`
  if (abs < 1) return `$${Number(value.toPrecision(6))}`
  if (abs < 1000) {
    return value.toLocaleString(undefined, {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 4
    })
  }
  return value.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
}

export function formatNativeValue(value: number, symbol: string): string {
  if (!Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  if (abs === 0) return `0 ${symbol}`
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : 6
  return `${value.toLocaleString(undefined, { maximumFractionDigits: digits })} ${symbol}`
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
