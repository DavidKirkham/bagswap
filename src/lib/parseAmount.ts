/** Typed decimal → raw token units. Rejects empty and non-numeric input. */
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
