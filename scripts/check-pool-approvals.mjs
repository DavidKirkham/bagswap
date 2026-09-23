import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pool = readFileSync(join(root, 'src/pages/PoolPage.tsx'), 'utf8')

assert.match(pool, /unlimitedApproval/, 'PoolPage must read unlimitedApproval from settings')
assert.match(pool, /approveAmount = unlimitedApproval \? maxUint256 : amount/, 'approvals must be exact by default')
assert.equal(
  /args: \[PULSEX_V2\.router, maxUint256\]/.test(pool),
  false,
  'PoolPage must not hardcode maxUint256 approve'
)
console.log('pool approval checks passed')
