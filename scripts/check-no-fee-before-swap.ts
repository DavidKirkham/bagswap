/**
 * Guard: SwapCard must not settle protocol fee before LI.FI / non-atomic swaps.
 * Run: node --experimental-strip-types scripts/check-no-fee-before-swap.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const swap = readFileSync(join(root, 'src/components/SwapCard.tsx'), 'utf8')

assert.equal(swap.includes('await payProtocolFee()'), false, 'SwapCard must not call payProtocolFee')
assert.match(
  swap,
  /atomicFee\s*\n\s*\? splitFee/,
  'fee split must require atomicFee so LI.FI/legacy do not skim before swap'
)
assert.match(swap, /waived on aggregator/, 'UI must disclose aggregator fee waiver')

console.log('no fee-before-swap checks passed')
