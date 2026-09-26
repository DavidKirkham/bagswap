/**
 * Explore copy-address helpers: checksummed contract address, nothing for native coins.
 *
 * Run: node --experimental-strip-types scripts/check-token-address.ts
 */
import assert from 'node:assert/strict'
import { copyableTokenAddress, shortAddress } from '../src/lib/tokenAddress.ts'

const YBAC = '0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4'

assert.equal(copyableTokenAddress({ address: YBAC.toLowerCase() }), YBAC, 'lowercase list address is checksummed')
assert.equal(copyableTokenAddress({ address: YBAC.toUpperCase().replace('0X', '0x') }), YBAC, 'uppercase is checksummed')
assert.equal(copyableTokenAddress({ address: ` ${YBAC} ` }), YBAC, 'whitespace trimmed')
assert.equal(copyableTokenAddress({ address: 'PLS', isNative: true }), null, 'native PLS has no contract')
assert.equal(copyableTokenAddress({ address: 'NATIVE', isNative: true }), null, 'native placeholder')
assert.equal(copyableTokenAddress({ address: YBAC, isNative: true }), null, 'isNative wins even with an address')
assert.equal(copyableTokenAddress({ address: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' }), null, 'native sentinel')
assert.equal(copyableTokenAddress({ address: '0x0000000000000000000000000000000000000000' }), null, 'zero address')
assert.equal(copyableTokenAddress({ address: '0x1234' }), null, 'not an address')
assert.equal(copyableTokenAddress({ address: '' }), null, 'empty')

assert.equal(shortAddress(YBAC), '0x7870…e2C4')
assert.equal(shortAddress('0x1234'), '0x1234')

console.log('token address checks passed')
