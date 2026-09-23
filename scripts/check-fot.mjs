import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
assert.ok(readFileSync(join(root, 'src/lib/transferTax.ts'), 'utf8').includes('FOT_ERROR'))
const swap = readFileSync(join(root, 'src/components/SwapCard.tsx'), 'utf8')
assert.match(swap, /assertNoTransferTax/)
console.log('fot checks passed')
