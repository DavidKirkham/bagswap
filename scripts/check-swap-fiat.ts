/**
 * Swap fiat labels must follow the portfolio price book and stay blank
 * when a quote is missing.
 *
 * Run: node --experimental-strip-types scripts/check-swap-fiat.ts
 */
import assert from 'node:assert/strict'
import { decimalStringToBigInt, quotientToBigInt, swapSideFiatLabel, swapSideRaw } from '../src/lib/swapFiat.ts'

function formatUsdValue(value: number): string {
  return value.toFixed(6)
}

const UNIT = 10n ** 18n

const label = (raw: bigint | null, decimals: number, price: number | null, loading: boolean) =>
  swapSideFiatLabel(raw, decimals, price, loading, formatUsdValue)

assert.equal(label(null, 18, 1, false), undefined, 'no amount hides the row')
assert.equal(label(0n, 18, 1, false), undefined, 'zero amount hides the row')
assert.equal(label(UNIT, 18, null, true), '…', 'loading price is a placeholder')
assert.equal(label(UNIT, 18, null, false), '—', 'missing price is an em dash')
assert.equal(label(UNIT, 18, 0, false), '—', 'non-positive price is not invented')
assert.equal(label(UNIT, 18, Number.NaN, false), '—', 'non-finite price is not invented')
assert.equal(label(UNIT, 18, -2, false), '—', 'negative price is not invented')

assert.equal(label(2n * UNIT, 18, 0.000034, false), '~0.000068', 'native PLS amount × USD')
assert.equal(label(2500n * UNIT, 18, 2, false), '~5000.000000', 'large balance uses raw units')
assert.equal(label(1_250_500_000n, 6, 1, false), '~1250.500000', '6-decimal token')

const typedPay = swapSideRaw({
  field: 'INPUT',
  side: 'pay',
  typed: '1.5',
  inputDecimals: 18,
  outputDecimals: 18,
  wrap: false,
  tradeInputRaw: 9n * UNIT
})
assert.equal(typedPay, 15n * UNIT / 10n, 'you pay follows the typed input')

const quotedReceive = swapSideRaw({
  field: 'INPUT',
  side: 'receive',
  typed: '1.5',
  inputDecimals: 18,
  outputDecimals: 8,
  wrap: false,
  tradeOutputRaw: 42n,
  lifiOutputRaw: 7n
})
assert.equal(quotedReceive, 42n, 'you receive prefers the trade quote')

const lifiReceive = swapSideRaw({
  field: 'INPUT',
  side: 'receive',
  typed: '1',
  inputDecimals: 18,
  outputDecimals: 18,
  wrap: false,
  lifiOutputRaw: 7n * UNIT
})
assert.equal(lifiReceive, 7n * UNIT, 'LI.FI output is used when there is no trade')

const exactOutPay = swapSideRaw({
  field: 'OUTPUT',
  side: 'pay',
  typed: '10',
  inputDecimals: 18,
  outputDecimals: 6,
  wrap: false,
  tradeInputRaw: 3n * UNIT
})
assert.equal(exactOutPay, 3n * UNIT, 'exact-out pay amount comes from the trade')

const wrapBoth = swapSideRaw({
  field: 'INPUT',
  side: 'receive',
  typed: '4',
  inputDecimals: 18,
  outputDecimals: 18,
  wrap: true,
  tradeOutputRaw: 99n * UNIT
})
assert.equal(wrapBoth, 4n * UNIT, 'wrap values the typed amount, not a route')

assert.equal(quotientToBigInt({ quotient: { toString: () => '1000' } }), 1000n)
assert.equal(quotientToBigInt(null), null)
assert.equal(decimalStringToBigInt('2500'), 2500n)
assert.equal(decimalStringToBigInt(''), null)
assert.equal(decimalStringToBigInt('1.5'), null)
assert.equal(decimalStringToBigInt('0'), null)

console.log('swap fiat checks passed')
