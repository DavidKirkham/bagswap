/**
 * Bridge tab: tx building, approvals, recipient/amount validation, receipt
 * parsing and pending-bridge persistence — both directions, including the
 * PulseChain → Ethereum claim encoding checked byte-for-byte against real
 * mainnet transfers (scripts/fixtures/bridge-reverse-mainnet.json).
 * Offline — no RPC needed.
 *
 * Run: npm run test:bridge   (node --experimental-strip-types scripts/check-bridge.ts)
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { decodeFunctionData, encodeFunctionData, getAddress, keccak256, toFunctionSelector, toHex } from 'viem'
import { BRIDGE_ASSETS, HOME_TO_FOREIGN_FEE, PULSECHAIN_BRIDGE, bridgeAsset } from '../src/config/bridge.ts'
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
import {
  HANDLE_NATIVE_TOKENS,
  HANDLE_NATIVE_TOKENS_AND_CALL,
  buildClaimCall,
  buildReverseSendCall,
  combineReverseLimits,
  decodeSignedCount,
  describeReverseMessage,
  extractReverseSentAmount,
  extractSignatureRequest,
  messageHash,
  nextReverseStatus,
  packSignatures,
  parseAmbMessage,
  parsePulseTxInput,
  plsGasBuffer,
  validateReverseAmount,
  type ReverseStatus
} from '../src/lib/bridgeReverse.ts'
import { bridgeDirectionFromSearch, bridgeSourceChainId } from '../src/lib/bridgeRoute.ts'
import {
  bridgeKey,
  isForward,
  isReverse,
  parseBridges,
  patchInto,
  sanitizeBridge,
  sanitizeReverse,
  upsertInto,
  type PendingBridge,
  type ReverseBridge
} from '../src/lib/bridgeStore.ts'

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

// ====================================================== PulseChain → Ethereum

type Fixture = {
  pulseTx: `0x${string}`
  pulseTxFrom: `0x${string}`
  pulseTxTo: `0x${string}`
  pulseTxInput: `0x${string}`
  receiptLogs: ReceiptLog[]
  messageId: `0x${string}`
  message: `0x${string}`
  signatures: `0x${string}`[]
  ethClaimTx: `0x${string}`
  ethClaimFn: string
  ethClaimInput: `0x${string}`
  ethClaimSignatures: `0x${string}`
}
const FIX = JSON.parse(readFileSync(new URL('./fixtures/bridge-reverse-mainnet.json', import.meta.url), 'utf8')) as Record<
  'USDC' | 'WETH_UNWRAP' | 'HEX',
  Fixture
>

// ---- constants / selectors
assert.equal(HOME_TO_FOREIGN_FEE, keccak256(toHex('homeToForeignFee')), 'HOME_TO_FOREIGN_FEE hash')
assert.equal(toFunctionSelector('handleNativeTokens(address,address,uint256)'), HANDLE_NATIVE_TOKENS)
assert.equal(toFunctionSelector('handleNativeTokensAndCall(address,address,uint256,bytes)'), HANDLE_NATIVE_TOKENS_AND_CALL)
assert.equal(toFunctionSelector('transferAndCall(address,uint256,bytes)'), '0x4000aea0')
assert.equal(toFunctionSelector('safeExecuteSignaturesWithAutoGasLimit(bytes,bytes)'), '0x23caab49')

// ---- real mainnet transfers: send tx, message, signatures and claim tx all re-encode byte-for-byte
const ERC677 = [{ type: 'function', name: 'transferAndCall', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'data', type: 'bytes' }], outputs: [{ type: 'bool' }] }] as const
for (const [name, fx, key, unwrap] of [
  ['USDC', FIX.USDC, 'USDC', false],
  ['WETH→ETH', FIX.WETH_UNWRAP, 'ETH', true],
  ['eHEX→HEX', FIX.HEX, 'HEX', false]
] as const) {
  const asset = bridgeAsset(key)!
  // receipt → signature request (only from the PulseChain AMB)
  const req = extractSignatureRequest(fx.receiptLogs)
  assert.ok(req, `${name}: UserRequestForSignature found`)
  assert.equal(req.messageId, fx.messageId, `${name}: messageId`)
  assert.equal(req.encodedData, fx.message, `${name}: encodedData`)
  assert.equal(
    extractSignatureRequest(fx.receiptLogs.map((log) => ({ ...log, address: OTHER }))),
    null,
    `${name}: spoofed AMB emitter ignored`
  )
  // message layout
  const msg = parseAmbMessage(fx.message)
  assert.equal(msg.messageId, fx.messageId)
  assert.equal(msg.sender, PULSECHAIN_BRIDGE.homeMediator)
  assert.equal(msg.executor, PULSECHAIN_BRIDGE.foreignMediator)
  assert.equal(msg.gasLimit, 2_000_000)
  assert.equal(msg.sourceChainId, 369n)
  assert.equal(msg.destinationChainId, 1n)
  // what the user gets
  const info = describeReverseMessage(fx.message)
  assert.equal(info.asset.key, key, `${name}: asset`)
  assert.equal(info.unwrapEth, unwrap, `${name}: unwrap flag`)
  assert.equal(info.recipient, getAddress(fx.pulseTxFrom), `${name}: final recipient is the sender`)
  // the user's PulseChain tx is exactly what buildReverseSendCall produces
  const sent = decodeFunctionData({ abi: ERC677, data: fx.pulseTxInput })
  const amount = sent.args[1]
  const call = buildReverseSendCall(asset, amount, fx.pulseTxFrom, { unwrapEth: unwrap })
  assert.equal(call.address.toLowerCase(), fx.pulseTxTo.toLowerCase(), `${name}: sent to the bridged token`)
  assert.equal(
    encodeFunctionData({ abi: call.abi, functionName: call.functionName, args: call.args }),
    fx.pulseTxInput.toLowerCase(),
    `${name}: transferAndCall calldata identical to the real tx`
  )
  // amount sent (value + fee) and the fee rate at the time (0.3%)
  const sentAmount = extractReverseSentAmount(fx.receiptLogs, fx.messageId)
  assert.ok(sentAmount)
  assert.equal(sentAmount.value, amount, `${name}: sent amount rebuilt from logs`)
  assert.equal(sentAmount.value - sentAmount.fee, info.value, `${name}: message value = sent − fee`)
  assert.equal((amount * 3n) / 1000n, sentAmount.fee, `${name}: 0.3% fee at the time`)
  // signatures → packed bytes identical to the real Ethereum claim
  assert.equal(messageHash(fx.message), keccak256(fx.message))
  assert.equal(packSignatures(fx.signatures), fx.ethClaimSignatures.toLowerCase(), `${name}: packed signatures identical`)
  const claim = buildClaimCall(fx.message, fx.signatures, 5)
  assert.equal(claim.address, PULSECHAIN_BRIDGE.foreignAmb)
  assert.equal(fx.ethClaimFn, 'safeExecuteSignaturesWithAutoGasLimit')
  assert.equal(
    encodeFunctionData({ abi: claim.abi, functionName: claim.functionName, args: claim.args }),
    fx.ethClaimInput.toLowerCase(),
    `${name}: claim calldata identical to the real Ethereum claim tx ${fx.ethClaimTx}`
  )
  assert.throws(() => buildClaimCall(fx.message, fx.signatures.slice(0, 4), 5), /4\/5/, `${name}: not enough signatures`)
  assert.throws(() => buildClaimCall(fx.message, [...fx.signatures.slice(0, 4), '0x'], 5), /4\/5/, 'empty slots do not count')
}
assert.throws(() => packSignatures([]), /No validator signatures/)
assert.throws(() => packSignatures(['0x1234']), /Malformed/)

// ---- unwrap routing
const wethCall = buildReverseSendCall(ETH, E18, USER, { unwrapEth: true })
assert.equal(wethCall.address, ETH.pulseAddress, 'WETH-from-Ethereum is sent back')
assert.equal(wethCall.args[0], PULSECHAIN_BRIDGE.homeMediator)
assert.equal(wethCall.args[2], `0x${PULSECHAIN_BRIDGE.wethRouter.slice(2)}${USER.slice(2)}`.toLowerCase(), 'router ++ receiver')
assert.equal(buildReverseSendCall(ETH, E18, USER).args[2], USER.toLowerCase(), 'WETH without unwrap → plain receiver')
assert.equal(buildReverseSendCall(USDC, 1n, USER, { unwrapEth: true }).args[2], USER.toLowerCase(), 'unwrap only applies to ETH')
assert.throws(() => buildReverseSendCall(USDC, 0n, USER), /positive/)
assert.throws(() => buildReverseSendCall(USDC, 1n, '0x0000000000000000000000000000000000000000'), /Recipient/)

// ---- message validation rejects anything that is not ours
const usdcMsg = FIX.USDC.message
const swapBytes = (hex: string, offset: number, replacement: string) =>
  `0x${hex.slice(2, 2 + offset * 2)}${replacement}${hex.slice(2 + offset * 2 + replacement.length)}` as `0x${string}`
const PLS_MEDIATOR = '0e18d0d556b652794ef12bf68b2dc857ef5f3996'
assert.throws(() => describeReverseMessage(swapBytes(usdcMsg, 32, PLS_MEDIATOR)), /different sender/, 'PLS mediator messages refused')
assert.throws(() => describeReverseMessage(swapBytes(usdcMsg, 52, PLS_MEDIATOR)), /not addressed/)
assert.throws(() => describeReverseMessage(swapBytes(usdcMsg, 81, '05')), /not a PulseChain → Ethereum/, 'wrong destination chain')
const usdcDataStart = 79 + 2 + 1
assert.throws(() => describeReverseMessage(swapBytes(usdcMsg, usdcDataStart, toFunctionSelector('handleBridgedTokens(address,address,uint256)').slice(2))), /not one of/, 'PulseChain-native (fork copy) tokens refused')
assert.throws(() => describeReverseMessage(swapBytes(usdcMsg, usdcDataStart + 4 + 12, '1111111111111111111111111111111111111111')), /does not list/)
assert.throws(() => parseAmbMessage('0x1234'), /too short/)

// ---- numMessagesSigned decoding
assert.deepEqual(decodeSignedCount(0n), { count: 0, collected: false })
assert.deepEqual(decodeSignedCount(3n), { count: 3, collected: false })
assert.deepEqual(decodeSignedCount((1n << 255n) | 5n), { count: 5, collected: true }, 'real value 0x8000…05')

// ---- state machine: Sent → signing → Ready → Claiming → Claimed
const S = (from: ReverseStatus, obs: Parameters<typeof nextReverseStatus>[1]) => nextReverseStatus(from, obs)
assert.equal(S('sent', { kind: 'receipt-ok' }), 'signing')
assert.equal(S('sent', { kind: 'receipt-reverted' }), 'failed')
assert.equal(S('sent', { kind: 'receipt-no-message' }), 'failed')
assert.equal(S('signing', { kind: 'signatures', collected: false }), 'signing')
assert.equal(S('signing', { kind: 'signatures', collected: true }), 'ready')
assert.equal(S('sent', { kind: 'signatures', collected: true }), 'sent', 'cannot skip the receipt')
assert.equal(S('ready', { kind: 'claim-submitted' }), 'claiming')
assert.equal(S('signing', { kind: 'claim-submitted' }), 'signing', 'no claim before signatures')
assert.equal(S('claiming', { kind: 'claim-reverted' }), 'ready', 'reverted claim can be retried')
assert.equal(S('claiming', { kind: 'claim-dropped' }), 'ready')
assert.equal(S('claiming', { kind: 'relayed', success: true }), 'claimed')
assert.equal(S('ready', { kind: 'relayed', success: true }), 'claimed', 'claimed elsewhere → no double claim')
assert.equal(S('signing', { kind: 'relayed', success: true }), 'claimed')
assert.equal(S('ready', { kind: 'relayed', success: false }), 'failed', 'executed but failed on Ethereum')
assert.equal(S('claimed', { kind: 'relayed', success: false }), 'claimed', 'claimed is final')
assert.equal(S('claimed', { kind: 'claim-reverted' }), 'claimed')
assert.equal(S('failed', { kind: 'receipt-ok' }), 'failed')
assert.equal(S('failed', { kind: 'relayed', success: true }), 'claimed', 'late success still wins')

// ---- reverse limits / amount validation
const rl = combineReverseLimits({
  homeMinPerTx: 18_000n,
  homeMaxPerTx: 10n ** 12n,
  homeDailyLimit: 10n ** 13n,
  homeSpentToday: 10n ** 13n - 5_000_000n,
  foreignExecutionMaxPerTx: 2_000_000n,
  foreignExecutionDailyLimit: 10n ** 14n,
  foreignExecutedToday: 0n
})
assert.equal(rl.maxPerTx, 2_000_000n)
assert.equal(rl.remainingToday, 5_000_000n)
const rbase = { asset: USDC, balance: 100_000_000n, plsBalance: 10_000n * E18, plsBuffer: 100n * E18, limits: rl }
assert.match(validateReverseAmount({ ...rbase, typed: '0.01' }).error ?? '', /Minimum per transfer is 0\.018 USDC/)
assert.match(validateReverseAmount({ ...rbase, typed: '3' }).error ?? '', /Maximum per transfer/)
assert.match(validateReverseAmount({ ...rbase, typed: '1', balance: 10n }).error ?? '', /Insufficient USDC \(from Ethereum\) balance on PulseChain/)
assert.match(validateReverseAmount({ ...rbase, typed: '1', plsBalance: E18 }).error ?? '', /PLS on PulseChain for gas/)
assert.deepEqual(validateReverseAmount({ ...rbase, typed: '1.5' }), { raw: 1_500_000n, error: null })
assert.deepEqual(validateReverseAmount({ ...rbase, typed: '' }), { raw: null, error: null })
assert.match(validateReverseAmount({ ...rbase, asset: HEX, typed: '1', balance: 0n, limits: null }).error ?? '', /eHEX/)
assert.equal(plsGasBuffer(null, 300_000n), 1_000n * E18)
assert.equal(plsGasBuffer(1n, 300_000n), E18, 'floor 1 PLS')
assert.equal(plsGasBuffer(500_000_000_000_000n, 300_000n), 500_000_000_000_000n * 300_000n * 3n)

// ---- recovery input / routing
assert.equal(parsePulseTxInput(FIX.USDC.pulseTx.toUpperCase().replace('0X', '0x')), FIX.USDC.pulseTx)
assert.equal(parsePulseTxInput(`https://scan.pulsechain.com/tx/${FIX.USDC.pulseTx}`), FIX.USDC.pulseTx)
assert.equal(parsePulseTxInput('0x1234'), null)
assert.equal(bridgeDirectionFromSearch('?from=pulsechain'), 'pls-to-eth')
assert.equal(bridgeDirectionFromSearch('?from=PulseChain&asset=USDC'), 'pls-to-eth')
assert.equal(bridgeDirectionFromSearch(''), 'eth-to-pls')
assert.equal(bridgeDirectionFromSearch('?from=ethereum'), 'eth-to-pls')
assert.equal(bridgeSourceChainId('pls-to-eth'), 369)
assert.equal(bridgeSourceChainId('eth-to-pls'), 1)

// ---- persistence: both directions in one list
const rev: ReverseBridge = {
  direction: 'pls-to-eth',
  pulseTxHash: FIX.USDC.pulseTx,
  asset: 'USDC',
  amount: '150000000',
  expected: '149550000',
  sender: USER,
  recipient: USER,
  unwrapEth: false,
  submittedAt: 1_700_000_000_000,
  status: 'sent'
}
const mixed = parseBridges(JSON.stringify([rev, entry]))
assert.equal(mixed.length, 2)
assert.ok(isReverse(mixed[0]) && isForward(mixed[1]))
assert.deepEqual(mixed[0], rev)
assert.deepEqual(mixed[1], entry, 'old entries keep their exact shape')
assert.equal(bridgeKey(rev), FIX.USDC.pulseTx.toLowerCase())
assert.equal(bridgeKey(entry), entry.ethTxHash.toLowerCase())
assert.equal(sanitizeReverse({ ...rev, status: 'arrived' }), null, 'forward status on reverse entry')
assert.equal(sanitizeBridge({ ...entry, direction: 'pls-to-eth' }), null)
assert.equal(sanitizeReverse({ ...rev, unwrapEth: true })?.unwrapEth, false, 'unwrap only for ETH')
assert.equal(sanitizeReverse({ ...rev, status: 'claiming' })?.status, 'sent', 'claiming without data → re-read')
assert.equal(
  sanitizeReverse({ ...rev, status: 'claiming', messageId: FIX.USDC.messageId, message: FIX.USDC.message })?.status,
  'ready',
  'claiming without claim hash → ready (claim again; relayedMessages guards double claims)'
)
assert.equal(sanitizeReverse({ ...rev, status: 'ready' })?.status, 'sent', 'ready needs the message')
assert.equal(sanitizeReverse({ ...rev, message: '0xzz' })?.message, undefined)
const withMsg = sanitizeReverse({ ...rev, status: 'ready', messageId: FIX.USDC.messageId, message: FIX.USDC.message, signatures: 5, requiredSignatures: 5 })
assert.equal(withMsg?.status, 'ready')
assert.equal(withMsg?.message, FIX.USDC.message)
let store = upsertInto([], entry)
store = upsertInto(store, rev)
assert.equal(store.length, 2)
assert.ok(isReverse(store[0]), 'newest first')
store = patchInto(store, FIX.USDC.pulseTx.toUpperCase().replace('0X', '0x'), { status: 'signing', messageId: FIX.USDC.messageId, message: FIX.USDC.message })
assert.equal((store[0] as ReverseBridge).status, 'signing', 'patch by PulseChain hash (case-insensitive)')
assert.equal((store[1] as PendingBridge).status, 'submitted', 'forward entry untouched')
assert.equal(patchInto(store, `0x${'00'.repeat(32)}`, { status: 'claimed' }), store, 'unknown key → same list')
store = upsertInto(store, { ...rev, status: 'ready' })
assert.equal(store.length, 2, 'upsert merges by key')
assert.equal((store[0] as ReverseBridge).message, FIX.USDC.message, 'merge keeps earlier fields')
// cap: open reverse transfers survive when the list overflows
let big: ReturnType<typeof upsertInto> = [{ ...rev, status: 'ready', messageId: FIX.USDC.messageId, message: FIX.USDC.message }]
for (let i = 0; i < 30; i += 1) big = upsertInto(big, { ...entry, ethTxHash: `0x${i.toString(16).padStart(64, '0')}`, status: 'arrived' })
assert.equal(big.length, 25)
assert.ok(big.some((item) => isReverse(item) && item.status === 'ready'), 'pending claim not evicted')

console.log('check-bridge: all assertions passed')
