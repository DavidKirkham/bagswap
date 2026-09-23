import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const swap = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/components/SwapCard.tsx'), 'utf8')
assert.match(swap, /readOnly=\{atomicFee\}/)
assert.match(swap, /atomicFee && field === 'OUTPUT'/)
assert.match(swap, /cannot be skipped/)
console.log('exact-out fee policy checks passed')
