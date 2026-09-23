/**
 * Regression: portfolio totals must include every valued row, including
 * balances whose locale display string is not a JavaScript number.
 *
 * Run: node --experimental-strip-types scripts/check-portfolio-value.ts
 */
import assert from 'node:assert/strict'
import { sumHoldingValues, valueHolding } from '../src/lib/portfolioValue.ts'

/**
 * Same grouping `formatRawAmount` applies before the balance column renders.
 * Portfolio used to value holdings with `Number(formatted)`, which is NaN.
 */
function localeBalance(amount: number): string {
  return amount.toLocaleString(undefined, { maximumFractionDigits: 6 })
}

const UNIT = 10n ** 18n

function assertClose(actual: number | null, expected: number, message: string) {
  assert.ok(actual != null && Number.isFinite(actual), message)
  assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: ${actual} !== ${expected}`)
}

// en-US (and most locales) group thousands. That display string must not be
// parsed back into the amount — Number("2,500") is NaN, which dropped the row.
const largeDisplay = localeBalance(2500)
assert.equal(Number(largeDisplay), NaN, 'locale balance display is not a JS number')
assert.match(largeDisplay, /2[.,\s\u00a0\u202f]?500/)

const pls = valueHolding(10_000n * UNIT, 18, 2, 1)
const wpls = valueHolding(500n * UNIT, 18, 2, 1)
const ybac = valueHolding(2_500n * UNIT, 18, 4, 2)
const hex = valueHolding(100_000n * 10n ** 8n, 8, 3, null)
const usdc = valueHolding(1_250_500_000n, 6, 1, 0.5)
const unpriced = valueHolding(9_000n * UNIT, 18, null, 12)
const tiny = valueHolding(10n ** 15n, 18, 2, 1)

assertClose(pls.usd, 20_000, 'native PLS')
assertClose(pls.native, 10_000, 'native PLS in PLS')
assertClose(wpls.usd, 1_000, 'WPLS is its own balance, not a second copy of PLS')
assertClose(ybac.usd, 10_000, 'YBAC above the thousands-separator threshold')
assertClose(ybac.native, 5_000, 'YBAC native quote')
assertClose(hex.usd, 300_000, '8-decimal curated token')
assert.equal(hex.native, null, 'missing native quote stays null')
assertClose(usdc.usd, 1_250.5, '6-decimal balance with a fraction')
assert.equal(unpriced.usd, null, 'no USD quote is excluded from the USD total')
assertClose(unpriced.native, 108_000, 'PLS quote still values the row when USD is missing')
assertClose(tiny.usd, 0.002, 'sub-dollar balance is still a value when shown')

const usdRows = [pls.usd, wpls.usd, ybac.usd, hex.usd, usdc.usd, unpriced.usd, tiny.usd]
const usdTotal = sumHoldingValues(usdRows)
const expectedUsd = 20_000 + 1_000 + 10_000 + 300_000 + 1_250.5 + 0.002
assertClose(usdTotal.total, expectedUsd, 'header USD equals the sum of valued rows')
assert.equal(usdTotal.priced, 6)
assert.equal(usdTotal.unpriced, 1)
assert.equal(usdTotal.partial, true)

const nativeRows = [pls.native, wpls.native, ybac.native, hex.native, unpriced.native]
const nativeTotal = sumHoldingValues(nativeRows)
assertClose(nativeTotal.total, 10_000 + 500 + 5_000 + 108_000, 'PLS total includes every native-quoted row')
assert.equal(nativeTotal.priced, 4)
assert.equal(nativeTotal.unpriced, 1)

// Zero and nonsense inputs never invent a number.
assert.deepEqual(valueHolding(0n, 18, 2, 1), { usd: 0, native: 0 })
assert.deepEqual(valueHolding(UNIT, Number.NaN, 2, 1), { usd: 2, native: 1 })
assert.equal(sumHoldingValues([]).total, 0)

console.log('portfolio value checks passed')
