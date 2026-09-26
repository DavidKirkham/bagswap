/**
 * Bridge tab: tx building, approvals, recipient/amount validation, receipt
 * parsing and pending-bridge persistence. Offline — no RPC needed.
 *
 * Run: npm run test:bridge   (node --experimental-strip-types scripts/check-bridge.ts)
 */
import assert from 'node:assert/strict'
import { encodeFunctionData, getAddress, toFunctionSelector } from 'viem'
import { BRIDGE_ASSETS, PULSECHAIN_BRIDGE, bridgeAsset } from '../src/config/bridge.ts'
import {
  DEFAULT_ETH_GAS_BUFFER,
  MIN_ETH_GAS_BUFFER,
  buildBridgeCall,
  combineLimits,
  ethGasBuffer,
  extractBridgeMessage,
  formatTokenAmount,
  maxBridgeable,
  planApprovals,
  resolveRecipient,
  validateBridgeAmount,
  type BridgeLimits,
  type ReceiptLog
} from '../src/lib/bridge.ts'
import { parseBridges, sanitizeBridge, upsertInto, type PendingBridge } from '../src/lib/bridgeStore.ts'

const ETH = bridgeAsset('eth')!
const USDC = bridgeAsset('USDC')!
const USDT = bridgeAsset('USDT')!
const HEX = bridgeAsset('HEX')!
const E18 = 10n ** 18n
const USER = '0x92a9cc8B05Aff8440a66005AdBf7C8ef5085FC4D'
const OTHER = '0x615B59eaE3115C4239AE02b52B128d35b09deC6a'

// ---- config sanity
for (const address of Object.values(PULSECHAIN_BRIDGE)) assert.equal(getAddress(address), address, `checksummed ${address}`)
for (const asset of BRIDGE_ASSETS) {
  assert.equal(getAddress(asset.pulseAddress), asset.pulseAddress, `${asset.key} pulse checksummed`)
  assert.equal(getAddress(asset.ethBridgeToken), asset.ethBridgeToken, `${asset.key} eth checksummed`)
  if (asset.ethAddress) assert.equal(asset.ethAddress, asset.ethBridgeToken)
}
assert.equal(ETH.ethAddress, null, 'ETH is native')
assert.equal(ETH.pulseAddress, '0x02DcdD04e3F455D838cd1249292C58f3B79e3C3C', 'ETH arrives as WETH from Ethereum')
assert.equal(HEX.pulseAddress, '0x57fde0a71132198BBeC939B98976993d8D89D225', 'HEX arrives as eHEX')
assert.equal(USDT.approveResetRequired, true)
assert.equal(bridgeAsset('nope'), undefined)

// ---- tx building (selectors match real mainnet bridge txs)
const native = buildBridgeCall(ETH, E18, USER)
assert.equal(native.kind, 'native')
assert.equal(native.address, PULSECHAIN_BRIDGE.wethRouter)
assert.equal(native.value, E18)
assert.deepEqual(native.args, [USER])
const nativeData = encodeFunctionData({ abi: native.abi, functionName: native.functionName, args: native.args })
assert.equal(nativeData.slice(0, 10), '0xf52cbf0e', 'wrapAndRelayTokens(address)')
assert.equal(toFunctionSelector('wrapAndRelayTokens(address)'), '0xf52cbf0e')

const erc = buildBridgeCall(USDC, 150_000_000n, USER.toLowerCase() as `0x${string}`)
assert.equal(erc.kind, 'erc20')
assert.equal(erc.address, PULSECHAIN_BRIDGE.foreignMediator)
assert.equal(erc.value, undefined, 'no ETH value on ERC-20 bridge')
assert.deepEqual(erc.args, [USDC.ethAddress, USER, 150_000_000n], 'token, receiver (checksummed), amount')
const ercData = encodeFunctionData({ abi: erc.abi, functionName: erc.functionName, args: erc.args })
assert.equal(ercData.slice(0, 10), '0xad58bdd1', 'relayTokens(address,address,uint256)')
assert.throws(() => buildBridgeCall(USDC, 0n, USER), /positive/)
assert.throws(() => buildBridgeCall(ETH, 1n, '0x0000000000000000000000000000000000000000'), /Recipient/)

// ---- approvals: exact amount, USDT reset
assert.deepEqual(planApprovals(ETH, 0n, E18), [], 'native needs no approval')
assert.deepEqual(planApprovals(USDC, 10n, 10n), [], 'enough allowance')
assert.deepEqual(planApprovals(USDC, 5n, 10n), [{ kind: 'approve', amount: 10n }], 'exact amount, no reset')
assert.deepEqual(planApprovals(USDT, 0n, 10n), [{ kind: 'approve', amount: 10n }])
assert.deepEqual(
  planApprovals(USDT, 5n, 10n),
  [
    { kind: 'reset', amount: 0n },
    { kind: 'approve', amount: 10n }
  ],
  'USDT resets a stale allowance first'
)

// ---- recipient
assert.deepEqual(resolveRecipient('', USER), { ok: true, address: USER, custom: false })
assert.equal(resolveRecipient('', null).ok, false)
assert.equal(resolveRecipient('0x1234', USER).ok, false)
assert.equal(resolveRecipient('hello', USER).ok, false)
const badChecksum = '0x92a9cc8b05Aff8440a66005AdBf7C8ef5085FC4D' // one letter case flipped
assert.notEqual(badChecksum, USER)
assert.match(String((resolveRecipient(badChecksum, USER) as { reason?: string }).reason), /checksum/, 'bad mixed-case checksum rejected')
assert.deepEqual(resolveRecipient(OTHER.toLowerCase(), USER), { ok: true, address: OTHER, custom: true })
assert.deepEqual(resolveRecipient(`  ${USER.toLowerCase()} `, USER), { ok: true, address: USER, custom: false })
assert.equal(resolveRecipient('0x0000000000000000000000000000000000000000', USER).ok, false)
assert.equal(resolveRecipient(PULSECHAIN_BRIDGE.foreignMediator, USER).ok, false, 'mediator blocked')
assert.equal(resolveRecipient(PULSECHAIN_BRIDGE.wethRouter, USER).ok, false, 'helper blocked')
assert.equal(resolveRecipient(HEX.pulseAddress.toLowerCase(), USER).ok, false, 'token contract blocked')

// ---- gas buffer
assert.equal(ethGasBuffer(null), DEFAULT_ETH_GAS_BUFFER)
assert.equal(ethGasBuffer(0n), DEFAULT_ETH_GAS_BUFFER)
assert.equal(ethGasBuffer(1_000_000n), MIN_ETH_GAS_BUFFER, 'tiny fee → floor')
assert.equal(ethGasBuffer(100_000_000_000n), 100_000_000_000n * 250_000n * 3n, '100 gwei → 3× estimate')
assert.equal(maxBridgeable(ETH, E18, 10n ** 16n), E18 - 10n ** 16n)
assert.equal(maxBridgeable(ETH, 10n ** 15n, 10n ** 16n), 0n)
assert.equal(maxBridgeable(USDC, 123n, 10n ** 16n), 123n, 'ERC-20 max is full balance')

// ---- limits
const limits: BridgeLimits = combineLimits({
  foreignMinPerTx: 18n * 10n ** 15n,
  foreignMaxPerTx: 1000n * E18,
  foreignDailyLimit: 5000n * E18,
  foreignSpentToday: 4990n * E18,
  homeExecutionMaxPerTx: 500n * E18,
  homeExecutionDailyLimit: 8000n * E18,
  homeExecutedToday: 0n
})
assert.equal(limits.maxPerTx, 500n * E18, 'max = min of both sides')
assert.equal(limits.remainingToday, 10n * E18, 'remaining = min of both sides')
assert.equal(limits.dailyLimit, 5000n * E18)
assert.equal(
  combineLimits({ foreignMinPerTx: 1n, foreignMaxPerTx: 9n, foreignDailyLimit: 5n, foreignSpentToday: 9n, homeExecutionMaxPerTx: 9n, homeExecutionDailyLimit: 9n, homeExecutedToday: 0n }).remainingToday,
  0n,
  'never negative'
)

// ---- amount validation
const base = { asset: ETH, balance: 2n * E18, ethBalance: 2n * E18, gasBuffer: 10n ** 16n, limits }
assert.deepEqual(validateBridgeAmount({ ...base, typed: '' }), { raw: null, error: null })
assert.deepEqual(validateBridgeAmount({ ...base, typed: '0' }), { raw: null, error: null })
assert.match(validateBridgeAmount({ ...base, typed: '1.2.3' }).error ?? '', /valid number/)
assert.match(validateBridgeAmount({ ...base, typed: '0.01' }).error ?? '', /Minimum per transfer is 0\.018 ETH/)
assert.match(validateBridgeAmount({ ...base, typed: '11' }).error ?? '', /daily limit/)
assert.match(validateBridgeAmount({ ...base, typed: '3', limits: null }).error ?? '', /Insufficient ETH/)
assert.match(validateBridgeAmount({ ...base, typed: '1.995' }).error ?? '', /Leave about 0\.01 ETH/)
assert.deepEqual(validateBridgeAmount({ ...base, typed: '1.5' }), { raw: 15n * 10n ** 17n, error: null })
assert.match(
  validateBridgeAmount({ ...base, typed: '600', limits: { ...limits, remainingToday: 10n ** 30n } }).error ?? '',
  /Maximum per transfer/
)
const usdcBase = { asset: USDC, balance: 100_000_000n, ethBalance: 10n ** 15n, gasBuffer: 10n ** 16n, limits: null }
assert.match(validateBridgeAmount({ ...usdcBase, typed: '50' }).error ?? '', /ETH on Ethereum for gas/)
assert.deepEqual(validateBridgeAmount({ ...usdcBase, ethBalance: E18, typed: '50' }), { raw: 50_000_000n, error: null })
assert.deepEqual(validateBridgeAmount({ ...usdcBase, balance: null, ethBalance: null, typed: '50' }), { raw: 50_000_000n, error: null }, 'unknown balances do not block')
assert.equal(formatTokenAmount(1_234_567_890_000n, 6), '1,234,567.89')
assert.equal(formatTokenAmount(1n, 18), '0.000000000000000001', 'dust stays visible')

// ---- receipt parsing (real mainnet USDC bridge tx 0x92658adb…2a80)
const MSG = '0x00050000809822368a3e57b54d6426d420b1294d3262f4f500000000000a81bc'
const logs: ReceiptLog[] = [
  {
    address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    topics: [
      '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
      '0x00000000000000000000000092a9cc8b05aff8440a66005adbf7c8ef5085fc4d',
      '0x0000000000000000000000001715a3e4a142d8b698131108995174f37aeba10d'
    ],
    data: '0x0000000000000000000000000000000000000000000000000000000008f0d180'
  },
  {
    address: '0x1715a3e4a142d8b698131108995174f37aeba10d',
    topics: [
      '0x59a9a8027b9c87b961e254899821c9a276b5efc35d1f7409ea4f291470f1629a',
      '0x000000000000000000000000a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      '0x00000000000000000000000092a9cc8b05aff8440a66005adbf7c8ef5085fc4d',
      MSG
    ],
    data: '0x0000000000000000000000000000000000000000000000000000000008f0d180'
  }
]
const message = extractBridgeMessage(logs)
assert.ok(message)
assert.equal(message.messageId, MSG)
assert.equal(message.value, 150_000_000n)
assert.equal(message.token.toLowerCase(), USDC.ethAddress!.toLowerCase())
assert.equal(extractBridgeMessage(logs.slice(0, 1)), null, 'no mediator event → null')
assert.equal(extractBridgeMessage([{ ...logs[1], address: OTHER }]), null, 'spoofed emitter ignored')

// ---- persistence
const entry: PendingBridge = {
  ethTxHash: '0x92658adbb96f9868290ae7a065f53ef8d262881c9e88b3d3b393ae5e1c2b2a80',
  asset: 'USDC',
  amount: '150000000',
  expected: '150000000',
  sender: USER,
  recipient: USER,
  submittedAt: 1_700_000_000_000,
  status: 'submitted'
}
assert.deepEqual(parseBridges(JSON.stringify([entry])), [entry])
assert.deepEqual(parseBridges('not json'), [])
assert.deepEqual(parseBridges('{"a":1}'), [])
assert.equal(sanitizeBridge({ ...entry, asset: 'DOGE' }), null)
assert.equal(sanitizeBridge({ ...entry, amount: '-1' }), null)
assert.equal(sanitizeBridge({ ...entry, recipient: 'x' }), null)
assert.equal(sanitizeBridge({ ...entry, status: 'weird' }), null)
assert.equal(sanitizeBridge({ ...entry, messageId: 'bad' })?.messageId, undefined, 'bad optional field dropped')
assert.equal(sanitizeBridge({ ...entry, expected: undefined })?.expected, entry.amount, 'expected defaults to amount')
const list1 = upsertInto([], entry)
const list2 = upsertInto(list1, { ...entry, status: 'waiting', messageId: MSG })
assert.equal(list2.length, 1)
assert.equal(list2[0].status, 'waiting')
assert.equal(list2[0].messageId, MSG)
const list3 = upsertInto(list2, { ...entry, ethTxHash: `0x${'ab'.repeat(32)}` })
assert.equal(list3.length, 2)
assert.equal(list3[0].ethTxHash, `0x${'ab'.repeat(32)}`, 'newest first')

console.log('check-bridge: all assertions passed')
