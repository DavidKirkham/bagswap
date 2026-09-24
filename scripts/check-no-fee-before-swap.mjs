/**
 * Guard: SwapCard must not settle protocol fee before LI.FI / non-atomic swaps.
 * Atomic paths (Pulse FeeRouter, LI.FI FeeSkimmer) skim inside the swap tx only.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const swap = readFileSync(join(root, 'src/components/SwapCard.tsx'), 'utf8')

assert.equal(swap.includes('await payProtocolFee()'), false, 'SwapCard must not call payProtocolFee')
assert.equal(swap.includes('settleProtocolFee('), false, 'SwapCard must not call settleProtocolFee before swaps')
assert.match(
  swap,
  /atomicFee\s*\n\s*\? splitFee/,
  'fee split must require atomicFee so non-atomic paths do not skim before swap'
)
assert.match(swap, /waived until a fee skimmer address is configured/, 'UI must disclose LI.FI waiver when skimmer missing')
assert.match(swap, /FEE_SKIMMER_ABI/, 'LI.FI atomic path must call BagSwapFeeSkimmer')
assert.match(swap, /executeTokens/, 'skimmer executeTokens must be referenced')
assert.match(swap, /executeNative/, 'skimmer executeNative must be referenced')

console.log('no fee-before-swap checks passed')
