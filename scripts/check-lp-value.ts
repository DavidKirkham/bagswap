/**
 * LP position USD valuation (Pool → Your liquidity).
 *
 * value = (lpBalance / totalSupply) × (reserve0 × price0 + reserve1 × price1)
 * A missing quote on a non-zero side is "—", never a one-sided ×2 guess.
 *
 * Run: node --experimental-strip-types scripts/check-lp-value.ts
 */
import assert from 'node:assert/strict'
import { lpUnderlying, lpUsdLabel, totalLpUsd, valueLpPosition } from '../src/lib/lpValue.ts'

const UNIT = 10n ** 18n

function assertClose(actual: number | null, expected: number, message: string) {
  assert.ok(actual != null && Number.isFinite(actual), `${message}: got ${actual}`)
  const tolerance = Math.max(1e-9, Math.abs(expected) * 1e-12)
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} !== ${expected}`)
}

// Share of reserves matches Remove Liquidity's floor division.
assert.equal(lpUnderlying(10n * UNIT, 1_000n * UNIT, 100n * UNIT), 100n * UNIT, '10% of 1,000 is 100')
assert.equal(lpUnderlying(1n, 10n, 3n), 3n, 'floors like pooledAmount')
assert.equal(lpUnderlying(0n, 10n, 3n), 0n, 'no LP is nothing')
assert.equal(lpUnderlying(1n, 10n, 0n), 0n, 'zero supply does not divide by zero')

// 10% of a WPLS (18 dec) / USDC (6 dec) pool: 1,000,000 WPLS + 50,000 USDC.
const plsUsdc = {
  lpBalance: 10n * UNIT,
  totalSupply: 100n * UNIT,
  reserve0: 1_000_000n * UNIT,
  reserve1: 50_000n * 10n ** 6n,
  decimals0: 18,
  decimals1: 6
}
const priced = valueLpPosition(plsUsdc, 0.00005, 1)
assert.equal(priced.amount0, 100_000n * UNIT)
assert.equal(priced.amount1, 5_000n * 10n ** 6n)
assertClose(priced.usd0, 5, '100,000 PLS at $0.00005')
assertClose(priced.usd1, 5_000, '5,000 USDC at $1')
assertClose(priced.usd, 5_005, 'position = share × (r0·p0 + r1·p1)')

// Same formula written the other way round.
const share = 10 / 100
assertClose(priced.usd, share * (1_000_000 * 0.00005 + 50_000 * 1), 'matches share × pool TVL')

// 8-decimal HEX side and a large balance above the thousands separator.
const hexPls = valueLpPosition(
  { lpBalance: 1n * UNIT, totalSupply: 4n * UNIT, reserve0: 2_000_000n * 10n ** 8n, reserve1: 80_000_000n * UNIT, decimals0: 8, decimals1: 18 },
  0.004,
  0.00005
)
assertClose(hexPls.usd0, 2_000, '500,000 HEX at $0.004')
assertClose(hexPls.usd1, 1_000, '20,000,000 PLS at $0.00005')
assertClose(hexPls.usd, 3_000, 'HEX/PLS quarter share')

// Missing / bad quotes: priced side still shown, position total stays null.
const missing1 = valueLpPosition(plsUsdc, 0.00005, null)
assertClose(missing1.usd0, 5, 'priced side keeps its value')
assert.equal(missing1.usd1, null, 'unpriced side is null')
assert.equal(missing1.usd, null, 'no one-sided ×2 estimate')
assert.equal(valueLpPosition(plsUsdc, null, null).usd, null, 'no quotes, no value')
assert.equal(valueLpPosition(plsUsdc, 0, 1).usd, null, 'zero price is not a quote')
assert.equal(valueLpPosition(plsUsdc, Number.NaN, 1).usd, null, 'NaN price is not a quote')
assert.equal(valueLpPosition(plsUsdc, -1, 1).usd, null, 'negative price is not a quote')
assert.equal(valueLpPosition(plsUsdc, Number.POSITIVE_INFINITY, 1).usd, null, 'infinite price is not a quote')

// An empty reserve side is worth exactly 0 even without a quote.
const oneSided = valueLpPosition({ ...plsUsdc, reserve1: 0n }, 0.00005, null)
assert.equal(oneSided.usd1, 0)
assertClose(oneSided.usd, 5, 'zero side does not block the value')

// Totals follow the portfolio's partial semantics.
const total = totalLpUsd([priced.usd, hexPls.usd, missing1.usd])
assertClose(total.total, 8_005, 'sum of priced positions')
assert.equal(total.priced, 2)
assert.equal(total.unpriced, 1)
assert.equal(total.partial, true)
const none = totalLpUsd([null, null])
assert.equal(none.priced, 0)
assert.equal(none.partial, false)
assert.equal(totalLpUsd([]).total, 0)

// Labels.
const fmt = (usd: number) => `$${usd.toFixed(2)}`
assert.equal(lpUsdLabel(5_005, false, fmt), '$5005.00')
assert.equal(lpUsdLabel(0, false, fmt), '$0.00')
assert.equal(lpUsdLabel(null, true, fmt), '…', 'loading placeholder')
assert.equal(lpUsdLabel(null, false, fmt), '—', 'missing price is an em dash')
assert.equal(lpUsdLabel(Number.NaN, false, fmt), '—')

console.log('lp value checks passed')
