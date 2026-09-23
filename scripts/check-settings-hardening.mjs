import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const wagmi = readFileSync(join(root, 'src/config/wagmi.ts'), 'utf8')
assert.match(wagmi, /Built-in RPCs first/)
assert.match(wagmi, /\.\.\.\(chain\.rpcUrls\.default\.http/)
assert.equal(/urls = \[\s*override,/.test(wagmi), false)
const settings = readFileSync(join(root, 'src/hooks/useSettings.ts'), 'utf8')
assert.match(settings, /MAX_DEFAULT_SLIPPAGE_BIPS = 1500/)
assert.match(settings, /normalizeCustomRpc/)
console.log('settings hardening checks passed')
