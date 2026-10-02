/**
 * Free gas on arrival: marker encoding/detection, every eligibility rule, the claim flow
 * (idempotency, one per recipient / sender, lock, caps, rollback, queue + sweep, IP limit)
 * against an in-memory store and a fake chain, public copy, and — unless --offline — a
 * read-only mainnet check that marked bridge calls behave exactly like unmarked ones and
 * that real bridges verify end to end.
 *
 * Run: npm run test:gas-drop            (Node 22.6+; add -- --offline to skip RPC checks)
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  concatHex,
  createPublicClient,
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionData,
  getAddress,
  http,
  parseAbi,
  parseEther,
  parseUnits,
  sliceHex,
  toHex,
  type Hex
} from 'viem'
import { Attribution } from 'ox/erc8021'
import {
  BRIDGE_ASSETS,
  FOREIGN_MEDIATOR_ABI,
  PULSECHAIN_BRIDGE,
  TOKENS_BRIDGED_EVENT,
  TOKENS_BRIDGING_INITIATED_EVENT,
  WETH_ROUTER_ABI,
  bridgeAsset
} from '../src/config/bridge.ts'
import { buildBridgeCall } from '../src/lib/bridge.ts'
import { sanitizeBridge } from '../src/lib/bridgeStore.ts'
import {
  GAS_DROP_COPY,
  GAS_DROP_DEFAULTS,
  GAS_DROP_MARKER,
  GAS_DROP_REASONS,
  evaluateEligibility,
  gasDropFormPlan,
  hasGasDropMarker,
  mapClaimResponse,
  nextAttemptDue,
  offerState,
  receivedUsd,
  type EligibilityInput,
  type GasDropConfig
} from '../src/lib/gasDrop.ts'
import { createRpcChain, findBridgeArrival, findBridgeInitiated, senderOf, type BridgeCheck, type BridgeFacts, type GasDropChain } from '../api/_lib/gasDropChain.ts'
import {
  KEYS,
  allowRequest,
  claimDrop,
  configFromEnv,
  gasDropStatus,
  normalizeHash,
  privateKeyFromEnv,
  registerBridge,
  sweepPending,
  type GasDropDeps
} from '../api/_lib/gasDropService.ts'
import { MemoryStore, UpstashStore, storeFromEnv, type GasDropStore } from '../api/_lib/gasDropStore.ts'

const OFFLINE = process.argv.includes('--offline')
let passed = 0
function ok(name: string) {
  passed += 1
  console.log(`  ✓ ${name}`)
}

const ALICE = getAddress('0x1111111111111111111111111111111111111111')
const BOB = getAddress('0x2222222222222222222222222222222222222222')
const CAROL = getAddress('0x3333333333333333333333333333333333333333')
const DAVE = getAddress('0x4444444444444444444444444444444444444444')
const tx = (n: number) => toHex(n, { size: 32 }) as Hex
const USDC = bridgeAsset('USDC')!
const ETH = bridgeAsset('ETH')!
const HEX_ASSET = bridgeAsset('HEX')!

console.log('marker')
// ------------------------------------------------------------------ marker
assert.equal(GAS_DROP_MARKER, Attribution.toDataSuffix({ codes: ['bagswap.me'] }), 'matches ox ERC-8021 encoder')
assert.equal((GAS_DROP_MARKER.length - 2) / 2, 28)
assert.ok(GAS_DROP_MARKER.endsWith('80218021802180218021802180218021'))
ok('ERC-8021 schema-0 suffix for "bagswap.me" (28 bytes), equal to ox Attribution.toDataSuffix')

const nativeCall = buildBridgeCall(ETH, parseEther('0.05'), ALICE)
const erc20Call = buildBridgeCall(USDC, parseUnits('50', 6), ALICE)
const nativeData = encodeFunctionData({ abi: nativeCall.abi, functionName: nativeCall.functionName, args: nativeCall.args })
const erc20Data = encodeFunctionData({ abi: erc20Call.abi, functionName: erc20Call.functionName, args: erc20Call.args })
const nativeMarked = concatHex([nativeData, GAS_DROP_MARKER])
const erc20Marked = concatHex([erc20Data, GAS_DROP_MARKER])
assert.equal(hasGasDropMarker(nativeData), false)
assert.equal(hasGasDropMarker(erc20Data), false)
assert.equal(hasGasDropMarker(nativeMarked), true)
assert.equal(hasGasDropMarker(erc20Marked), true)
assert.equal(hasGasDropMarker(nativeMarked.toUpperCase().replace('0X', '0x')), true, 'case-insensitive')
ok('detects the suffix on both bridge calls, not on plain calldata')

// Marker still decodes to the same arguments (what the wallet shows / what Solidity reads).
assert.deepEqual(decodeFunctionData({ abi: WETH_ROUTER_ABI, data: nativeMarked }).args, [ALICE])
assert.deepEqual(decodeFunctionData({ abi: FOREIGN_MEDIATOR_ABI, data: erc20Marked }).args, [getAddress(USDC.ethAddress!), ALICE, parseUnits('50', 6)])
ok('marked calldata decodes to identical arguments')

// Safe execTransaction wraps our calldata (bytes param) → "contains" still matches.
const SAFE_ABI = parseAbi([
  'function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool)'
])
const safeData = encodeFunctionData({
  abi: SAFE_ABI,
  functionName: 'execTransaction',
  args: [PULSECHAIN_BRIDGE.foreignMediator, 0n, erc20Marked, 0, 0n, 0n, 0n, ALICE, ALICE, '0x1234']
})
assert.equal(hasGasDropMarker(safeData), true)
ok('matches when a Safe wraps the marked call')

// Nibble-shifted (not byte-aligned) occurrences do not count.
const shifted = `0x0${GAS_DROP_MARKER.slice(2)}0` as Hex
assert.equal(hasGasDropMarker(shifted), false)
assert.equal(hasGasDropMarker(sliceHex(nativeMarked, 0, (nativeMarked.length - 2) / 2 - 1)), false, 'truncated marker')
for (const bad of [null, undefined, '', '0x', 'bagswap.me', '0xzz' + GAS_DROP_MARKER.slice(2)]) assert.equal(hasGasDropMarker(bad as string), false)
ok('ignores misaligned, truncated and malformed input')

console.log('rules')
// ------------------------------------------------------------------ eligibility
const cfg: GasDropConfig = { ...GAS_DROP_DEFAULTS, enabled: true }
assert.equal(GAS_DROP_DEFAULTS.dropWei, parseEther('3000'))
assert.equal(GAS_DROP_DEFAULTS.minUsd, 25)
assert.equal(GAS_DROP_DEFAULTS.maxRecipientWei, parseEther('500'))
assert.equal(GAS_DROP_DEFAULTS.dailyCap, 100)
assert.equal(GAS_DROP_DEFAULTS.budgetWei, parseEther('3000000'))
assert.equal(GAS_DROP_DEFAULTS.enabled, false, 'off unless GAS_DROP_ENABLED=true')
ok('approved defaults: 3,000 PLS, $25, <500 PLS, 100/day, 3M PLS budget, off by default')

const base: EligibilityInput = {
  config: cfg,
  operational: true,
  hasMarker: true,
  ageSeconds: 3600,
  receivedUsd: 100,
  recipientBalanceWei: 0n,
  recipientIsContract: false,
  recipientClaimed: false,
  senderClaimed: false,
  dropsToday: 0,
  spentWei: 0n,
  walletBalanceWei: parseEther('1000000'),
  gasReserveWei: parseEther('50')
}
const reasonOf = (patch: Partial<EligibilityInput>) => {
  const r = evaluateEligibility({ ...base, ...patch })
  return r.ok ? 'ok' : r.reason
}
assert.equal(reasonOf({}), 'ok')
assert.equal(reasonOf({ operational: false }), 'paused')
assert.equal(reasonOf({ config: { ...cfg, enabled: false } }), 'paused')
assert.equal(reasonOf({ hasMarker: false }), 'no-marker')
assert.equal(reasonOf({ ageSeconds: cfg.maxAgeSeconds }), 'ok')
assert.equal(reasonOf({ ageSeconds: cfg.maxAgeSeconds + 1 }), 'too-old')
assert.equal(reasonOf({ receivedUsd: null }), 'no-price')
assert.equal(reasonOf({ receivedUsd: 24.99 }), 'too-small')
assert.equal(reasonOf({ receivedUsd: 25 }), 'ok')
assert.equal(reasonOf({ recipientIsContract: true }), 'contract-recipient')
assert.equal(reasonOf({ recipientClaimed: true }), 'recipient-claimed')
assert.equal(reasonOf({ senderClaimed: true }), 'sender-claimed')
assert.equal(reasonOf({ recipientBalanceWei: parseEther('499.999') }), 'ok')
assert.equal(reasonOf({ recipientBalanceWei: parseEther('500') }), 'has-pls')
assert.equal(reasonOf({ spentWei: parseEther('2997000') }), 'ok', 'last drop that fits the budget')
assert.equal(reasonOf({ spentWei: parseEther('2997001') }), 'sold-out')
assert.equal(reasonOf({ walletBalanceWei: parseEther('15050') }), 'ok', '5 drops + gas reserve')
assert.equal(reasonOf({ walletBalanceWei: parseEther('15049') }), 'sold-out')
assert.equal(reasonOf({ dropsToday: 99 }), 'ok')
assert.equal(reasonOf({ dropsToday: 100 }), 'daily-limit')
// precedence: bridge facts before recipient before supply
assert.equal(reasonOf({ hasMarker: false, recipientBalanceWei: parseEther('9999'), dropsToday: 100 }), 'no-marker')
assert.equal(reasonOf({ receivedUsd: 1, recipientClaimed: true }), 'too-small')
assert.equal(reasonOf({ recipientClaimed: true, dropsToday: 100 }), 'recipient-claimed')
ok('each rule at its boundary, and rule precedence')

for (const [reason, final] of Object.entries({
  'no-marker': true, 'too-small': true, 'has-pls': true, 'recipient-claimed': true, 'sender-claimed': true,
  'contract-recipient': true, 'too-old': true, pending: false, 'daily-limit': false, 'sold-out': false, paused: false, 'no-price': false
})) assert.equal(GAS_DROP_REASONS[reason as keyof typeof GAS_DROP_REASONS].final, final, reason)
ok('final vs retryable reasons')

assert.equal(receivedUsd('USDC', parseUnits('25', 6), 6, null), 25)
assert.equal(receivedUsd('DAI', parseUnits('24.5', 18), 18, null), 24.5)
assert.equal(receivedUsd('ETH', parseEther('0.01'), 18, 2672), 26.72)
assert.equal(receivedUsd('ETH', parseEther('1'), 18, null), null)
assert.ok(Math.abs(receivedUsd('HEX', parseUnits('25000', 8), 8, 0.001153)! - 28.825) < 1e-9)
ok('USD value: stables at $1, ETH/HEX need a price, decimals respected (HEX = 8)')

assert.equal(offerState({ config: cfg, operational: true, dropsToday: 0, spentWei: 0n, walletBalanceWei: parseEther('1000000'), gasReserveWei: 0n }), 'on')
assert.equal(offerState({ config: cfg, operational: true, dropsToday: 100, spentWei: 0n, walletBalanceWei: parseEther('1000000'), gasReserveWei: 0n }), 'daily-limit')
assert.equal(offerState({ config: cfg, operational: true, dropsToday: 0, spentWei: 0n, walletBalanceWei: 0n, gasReserveWei: 0n }), 'sold-out', 'unfunded wallet hides the offer')
assert.equal(offerState({ config: cfg, operational: false, dropsToday: 0, spentWei: 0n, walletBalanceWei: parseEther('1000000'), gasReserveWei: 0n }), 'paused')
ok('offer state (on / daily-limit / sold-out incl. low wallet / paused)')

// env config + kill switch
const envCfg = configFromEnv({})
assert.equal(envCfg.enabled, false)
assert.equal(envCfg.dropWei, parseEther('3000'))
assert.equal(configFromEnv({ GAS_DROP_ENABLED: 'true' }).enabled, true)
assert.equal(configFromEnv({ GAS_DROP_ENABLED: 'TRUE ' }).enabled, true)
for (const v of ['1', 'yes', 'false', 'on', '']) assert.equal(configFromEnv({ GAS_DROP_ENABLED: v }).enabled, false, v)
const custom = configFromEnv({ GAS_DROP_PLS: '2500', GAS_DROP_MIN_USD: '30', GAS_DROP_DAILY_CAP: '50', GAS_DROP_BUDGET_PLS: '5000000', GAS_DROP_MAX_RECIPIENT_PLS: '250' })
assert.equal(custom.dropWei, parseEther('2500'))
assert.equal(custom.minUsd, 30)
assert.equal(custom.dailyCap, 50)
assert.equal(custom.budgetWei, parseEther('5000000'))
assert.equal(custom.maxRecipientWei, parseEther('250'))
const junk = configFromEnv({ GAS_DROP_PLS: '-5', GAS_DROP_MIN_USD: 'abc', GAS_DROP_DAILY_CAP: '1e9', GAS_DROP_BUDGET_PLS: '1.5' })
assert.equal(junk.dropWei, parseEther('3000'))
assert.equal(junk.minUsd, 25)
assert.equal(junk.dailyCap, 100)
assert.equal(junk.budgetWei, parseEther('3000000'))
assert.equal(privateKeyFromEnv({}), null)
assert.equal(privateKeyFromEnv({ GAS_DROP_PRIVATE_KEY: '0x1234' }), null)
assert.equal(privateKeyFromEnv({ GAS_DROP_PRIVATE_KEY: 'a'.repeat(64) }), `0x${'a'.repeat(64)}`)
assert.equal(storeFromEnv({}), null)
assert.equal(storeFromEnv({ KV_REST_API_URL: 'http://insecure', KV_REST_API_TOKEN: 't' }), null)
assert.ok(storeFromEnv({ KV_REST_API_URL: 'https://x.upstash.io', KV_REST_API_TOKEN: 't' }))
assert.ok(storeFromEnv({ UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' }))
ok('env: kill switch only on "true", overrides validated, malformed key/store → off')

console.log('event parsing')
// ------------------------------------------------------------------ events
const MSG = tx(0xabc)
function initiatedLog(token: Hex, sender: Hex, value: bigint, messageId: Hex, address: string = PULSECHAIN_BRIDGE.foreignMediator) {
  return {
    address,
    topics: encodeEventTopics({ abi: [TOKENS_BRIDGING_INITIATED_EVENT], eventName: 'TokensBridgingInitiated', args: { token, sender, messageId } }) as Hex[],
    data: encodeAbiParameters([{ type: 'uint256' }], [value])
  }
}
function bridgedLog(token: Hex, recipient: Hex, value: bigint, messageId: Hex, address: string = PULSECHAIN_BRIDGE.homeMediator) {
  return {
    address,
    topics: encodeEventTopics({ abi: [TOKENS_BRIDGED_EVENT], eventName: 'TokensBridged', args: { token, recipient, messageId } }) as Hex[],
    data: encodeAbiParameters([{ type: 'uint256' }], [value])
  }
}
const fakeToken = getAddress('0x9999999999999999999999999999999999999999')
assert.equal(findBridgeInitiated([initiatedLog(USDC.ethBridgeToken, ALICE, 1n, MSG, CAROL)]), null, 'wrong emitter ignored')
assert.equal(findBridgeInitiated([initiatedLog(fakeToken, ALICE, 1n, MSG)]), null, 'unsupported token ignored')
const init = findBridgeInitiated([initiatedLog(fakeToken, ALICE, 1n, MSG), initiatedLog(USDC.ethBridgeToken, ALICE, 50_000_000n, MSG)])
assert.equal(init?.asset.key, 'USDC')
assert.equal(init?.value, 50_000_000n)
assert.equal(findBridgeInitiated([initiatedLog(ETH.ethBridgeToken, PULSECHAIN_BRIDGE.wethRouter, 1n, MSG)])?.asset.key, 'ETH')
assert.equal(findBridgeArrival([bridgedLog(USDC.pulseAddress, BOB, 5n, MSG, CAROL)], MSG, USDC), null, 'wrong emitter ignored')
assert.equal(findBridgeArrival([bridgedLog(USDC.pulseAddress, BOB, 5n, tx(1))], MSG, USDC), null, 'other message ignored')
assert.equal(findBridgeArrival([bridgedLog(HEX_ASSET.pulseAddress, BOB, 5n, MSG)], MSG, USDC), null, 'token must match asset')
assert.deepEqual(findBridgeArrival([bridgedLog(USDC.pulseAddress, BOB, 5n, MSG)], MSG, USDC), { recipient: BOB, value: 5n })
assert.equal(senderOf(PULSECHAIN_BRIDGE.wethRouter, ALICE), ALICE, 'ETH via WETH router → tx signer')
assert.equal(senderOf(BOB, ALICE), BOB, 'ERC-20 → mediator caller (EOA or Safe)')
ok('TokensBridgingInitiated / TokensBridged parsing only trusts the official mediators; sender for ETH = signer')

console.log('claim flow')
// ------------------------------------------------------------------ service
class FakeChain implements GasDropChain {
  bridges = new Map<string, BridgeCheck>()
  balances = new Map<string, bigint>()
  contracts = new Set<string>()
  wallet = parseEther('1000000')
  sends: { to: Hex; value: bigint }[] = []
  failNextSend = false
  sendDelayMs = 0
  prices: Record<string, number | null> = { ETH: 2672, HEX: 0.00115 }
  markers = new Map<string, boolean | null>()
  async txHasMarker(h: Hex) {
    return this.markers.has(h) ? this.markers.get(h)! : true
  }
  async verifyBridge(h: Hex) {
    return this.bridges.get(h) ?? { kind: 'pending' as const }
  }
  async priceUsd(asset: { key: string }) {
    return ['USDC', 'USDT', 'DAI'].includes(asset.key) ? 1 : (this.prices[asset.key] ?? null)
  }
  async recipientState(a: Hex) {
    return { balanceWei: this.balances.get(a.toLowerCase()) ?? 0n, isContract: this.contracts.has(a.toLowerCase()) }
  }
  async walletBalance() {
    return this.wallet
  }
  gasReserveWei() {
    return parseEther('50')
  }
  async sendDrop(to: Hex, value: bigint) {
    if (this.sendDelayMs) await new Promise((r) => setTimeout(r, this.sendDelayMs))
    if (this.failNextSend) {
      this.failNextSend = false
      throw new Error('rpc down')
    }
    this.sends.push({ to, value })
    this.wallet -= value
    return toHex(this.sends.length + 0xd00, { size: 32 }) as Hex
  }
}

let clock = Date.parse('2026-09-28T12:00:00Z')
const now = () => clock
function facts(p: Partial<BridgeFacts> = {}): BridgeCheck {
  return {
    kind: 'ok',
    facts: {
      asset: USDC,
      received: parseUnits('100', 6),
      recipient: ALICE,
      sender: BOB,
      ethTimestamp: Math.floor(clock / 1000) - 1800,
      messageId: MSG,
      hasMarker: true,
      ...p
    }
  }
}
function setup(config: Partial<GasDropConfig> = {}) {
  const store = new MemoryStore(now)
  const chain = new FakeChain()
  const deps: GasDropDeps = { config: { ...cfg, ...config }, operational: true, store, chain, now }
  return { store, chain, deps }
}

{
  const { chain, deps, store } = setup()
  chain.bridges.set(tx(1), facts())
  const first = await claimDrop(deps, tx(1))
  assert.equal(first.status, 'sent')
  assert.equal(chain.sends.length, 1)
  assert.deepEqual(chain.sends[0], { to: ALICE, value: parseEther('3000') })
  const again = await claimDrop(deps, tx(1))
  assert.deepEqual(again, first, 'idempotent: same hash, no second send')
  assert.equal(chain.sends.length, 1)
  assert.equal(await store.get(KEYS.day('2026-09-28')), '1')
  assert.equal(await store.get(KEYS.spent), '3000')
  ok('happy path sends 3,000 PLS to the TokensBridged recipient once; repeat claims return the same tx')

  // same recipient, different bridge + sender
  chain.bridges.set(tx(2), facts({ sender: CAROL }))
  const r2 = await claimDrop(deps, tx(2))
  assert.equal(r2.status, 'ineligible')
  assert.equal(r2.status === 'ineligible' && r2.reason, 'recipient-claimed')
  // same sender, fresh recipient
  chain.bridges.set(tx(3), facts({ recipient: DAVE }))
  const r3 = await claimDrop(deps, tx(3))
  assert.equal(r3.status === 'ineligible' && r3.reason, 'sender-claimed')
  assert.equal(chain.sends.length, 1)
  // final result is cached: no more RPC work
  chain.bridges.delete(tx(3))
  assert.equal((await claimDrop(deps, tx(3))).status, 'ineligible')
  ok('one drop per PulseChain recipient AND per Ethereum sender; final answers are cached')
}

{
  const { chain, deps } = setup()
  chain.sendDelayMs = 30
  chain.bridges.set(tx(1), facts({ sender: BOB }))
  chain.bridges.set(tx(2), facts({ sender: CAROL })) // same recipient, different sender
  const results = await Promise.all([claimDrop(deps, tx(1)), claimDrop(deps, tx(2))])
  assert.equal(chain.sends.length, 1, 'never two drops to one recipient, even concurrently')
  assert.ok(results.some((r) => r.status === 'sent'))
  assert.ok(results.some((r) => r.status !== 'sent'))
  ok('concurrent claims for one recipient → exactly one send (lock + NX reservation)')
}

{
  const { chain, deps, store } = setup()
  chain.bridges.set(tx(1), facts())
  chain.failNextSend = true
  const failed = await claimDrop(deps, tx(1))
  assert.equal(failed.status, 'retry')
  assert.equal(await store.get(KEYS.recipient(ALICE)), null, 'recipient reservation released')
  assert.equal(await store.get(KEYS.sender(BOB)), null, 'sender reservation released')
  assert.equal(await store.get(KEYS.lock), null, 'lock released')
  assert.deepEqual(await store.zrangeByScore(KEYS.pending, 0, Infinity, 10), [tx(1)], 'queued for retry')
  assert.equal((await claimDrop(deps, tx(1))).status, 'sent')
  assert.equal(chain.sends.length, 1)
  ok('send failure rolls back reservations and the lock; retry succeeds')
}

{
  const { chain, deps, store } = setup()
  await store.set(KEYS.lock, 'someone-else', { ttlMs: 60_000 })
  chain.bridges.set(tx(1), facts())
  const busy = await claimDrop(deps, tx(1))
  assert.equal(busy.status === 'retry' && busy.reason, 'busy')
  assert.equal(chain.sends.length, 0)
  ok('another send in progress → busy, nothing sent')
}

{
  const { chain, deps, store } = setup({ dailyCap: 2 })
  chain.bridges.set(tx(1), facts({ recipient: ALICE, sender: BOB }))
  chain.bridges.set(tx(2), facts({ recipient: CAROL, sender: DAVE }))
  chain.bridges.set(tx(3), facts({ recipient: getAddress('0x5555555555555555555555555555555555555555'), sender: getAddress('0x6666666666666666666666666666666666666666') }))
  assert.equal((await claimDrop(deps, tx(1))).status, 'sent')
  assert.equal((await claimDrop(deps, tx(2))).status, 'sent')
  const third = await claimDrop(deps, tx(3))
  assert.equal(third.status === 'retry' && third.reason, 'daily-limit')
  assert.deepEqual(await store.zrangeByScore(KEYS.pending, 0, Infinity, 10), [tx(3)])
  assert.equal((await sweepPending(deps)).sent, 0, 'sweep same day: still capped')
  clock += 86_400_000 // next UTC day
  chain.bridges.set(tx(3), facts({ recipient: getAddress('0x5555555555555555555555555555555555555555'), sender: getAddress('0x6666666666666666666666666666666666666666') }))
  const swept = await sweepPending(deps)
  assert.equal(swept.sent, 1)
  assert.equal(chain.sends.length, 3)
  assert.equal(await store.zcard(KEYS.pending), 0)
  clock -= 86_400_000
  ok('daily cap (UTC day): over-cap bridges queue and the cron sweep sends them the next day')
}

{
  const { chain, deps } = setup({ budgetWei: parseEther('6000') })
  chain.bridges.set(tx(1), facts({ recipient: ALICE, sender: BOB }))
  chain.bridges.set(tx(2), facts({ recipient: CAROL, sender: DAVE }))
  chain.bridges.set(tx(3), facts({ recipient: getAddress('0x5555555555555555555555555555555555555555'), sender: getAddress('0x6666666666666666666666666666666666666666') }))
  await claimDrop(deps, tx(1))
  await claimDrop(deps, tx(2))
  const r = await claimDrop(deps, tx(3))
  assert.equal(r.status === 'retry' && r.reason, 'sold-out')
  assert.equal(chain.sends.length, 2)
  ok('lifetime budget stops drops automatically')
}

{
  const { chain, deps } = setup()
  chain.bridges.set(tx(1), facts())
  chain.balances.set(ALICE.toLowerCase(), parseEther('600'))
  assert.equal((await claimDrop(deps, tx(1))).status, 'ineligible')
  chain.bridges.set(tx(2), facts({ recipient: CAROL, sender: DAVE }))
  chain.contracts.add(CAROL.toLowerCase())
  const c = await claimDrop(deps, tx(2))
  assert.equal(c.status === 'ineligible' && c.reason, 'contract-recipient')
  chain.bridges.set(tx(3), facts({ recipient: DAVE, sender: getAddress('0x7777777777777777777777777777777777777777'), received: parseUnits('24.99', 6) }))
  const small = await claimDrop(deps, tx(3))
  assert.equal(small.status === 'ineligible' && small.reason, 'too-small')
  chain.bridges.set(tx(4), facts({ recipient: DAVE, sender: getAddress('0x8888888888888888888888888888888888888888'), asset: HEX_ASSET, received: parseUnits('100000', 8) }))
  chain.prices.HEX = null
  const noPrice = await claimDrop(deps, tx(4))
  assert.equal(noPrice.status === 'retry' && noPrice.reason, 'no-price')
  chain.prices.HEX = 0.00115
  assert.equal((await claimDrop(deps, tx(4))).status, 'sent', 'priced later → sent ($115 of HEX)')
  chain.bridges.set(tx(5), { kind: 'final', reason: 'no-marker' })
  const nm = await claimDrop(deps, tx(5))
  assert.equal(nm.status === 'ineligible' && nm.reason, 'no-marker')
  assert.equal(chain.sends.length, 1)
  ok('holds ≥500 PLS / contract / under $25 / no marker → ineligible; missing price → retried')
}

{
  const { chain, deps, store } = setup()
  const p = await claimDrop(deps, tx(9))
  assert.equal(p.status, 'pending')
  assert.deepEqual(await store.zrangeByScore(KEYS.pending, 0, Infinity, 10), [tx(9)])
  assert.deepEqual(await registerBridge(deps, tx(10)), { queued: true })
  chain.markers.set(tx(11), false)
  assert.deepEqual(await registerBridge(deps, tx(11)), { queued: false, reason: 'no-marker' })
  chain.markers.set(tx(12), null)
  assert.deepEqual(await registerBridge(deps, tx(12)), { queued: true }, 'not visible yet → queue anyway (sweep re-verifies)')
  // stale registrations expire
  clock += (cfg.maxAgeSeconds + 2 * 86_400) * 1000
  const s = await sweepPending(deps)
  assert.equal(s.expired, 3)
  clock -= (cfg.maxAgeSeconds + 2 * 86_400) * 1000
  ok('not-yet-arrived bridges queue; register rejects unmarked txs; stale queue entries expire')
}

{
  const { chain, deps } = setup()
  chain.bridges.set(tx(1), facts())
  assert.equal((await claimDrop({ ...deps, operational: false }, tx(1))).status, 'retry')
  assert.equal((await claimDrop({ ...deps, config: { ...deps.config, enabled: false } }, tx(1))).status, 'retry')
  assert.equal((await claimDrop({ ...deps, store: null }, tx(1))).status, 'retry')
  assert.equal(chain.sends.length, 0)
  assert.deepEqual(await registerBridge({ ...deps, operational: false }, tx(1)), { queued: false, reason: 'paused' })
  assert.equal((await sweepPending({ ...deps, config: { ...deps.config, enabled: false } })).checked, 0)
  ok('kill switch / missing key / missing store → nothing is sent')
}

{
  const store = new MemoryStore(now)
  for (let i = 0; i < 10; i += 1) assert.equal(await allowRequest(store, '203.0.113.7', 'claim', 10, clock), true)
  assert.equal(await allowRequest(store, '203.0.113.7', 'claim', 10, clock), false, '11th in the hour blocked')
  assert.equal(await allowRequest(store, '198.51.100.1', 'claim', 10, clock), true, 'other IPs unaffected')
  assert.equal(await allowRequest(store, '203.0.113.7', 'claim', 10, clock + 3_600_000), true, 'next hour resets')
  const keys = JSON.stringify([...(store as unknown as { values: Map<string, unknown> }).values.keys()])
  assert.ok(!keys.includes('203.0.113.7'), 'IPs are stored hashed')
  ok('per-IP limit: 10 per hour, IPs hashed')
}

{
  const { chain, deps } = setup()
  const st = await gasDropStatus(deps, ALICE)
  assert.deepEqual(st, { offer: 'on', dropPls: '3,000', minUsd: 25, recipient: { state: 'eligible' } })
  chain.balances.set(CAROL.toLowerCase(), parseEther('1000'))
  assert.equal((await gasDropStatus(deps, CAROL)).recipient?.state, 'has-pls')
  chain.wallet = 0n
  assert.equal((await gasDropStatus(deps)).offer, 'sold-out', 'unfunded wallet → offer hidden')
  assert.equal((await gasDropStatus({ ...deps, operational: false })).offer, 'paused')
  const body = JSON.stringify(await gasDropStatus(deps, ALICE))
  assert.ok(!/0x[0-9a-f]{40}/i.test(body), 'status never exposes an address (drop wallet stays private)')
  ok('status endpoint: offer + recipient pre-check, no wallet address')
}

assert.equal(normalizeHash(`0x${'A'.repeat(64)}`), `0x${'a'.repeat(64)}`)
assert.equal(normalizeHash('0x1234'), null)
assert.equal(normalizeHash({}), null)

console.log('client')
// ------------------------------------------------------------------ client pieces
const on = { offer: 'on' as const, dropPls: '3,000', minUsd: 25 }
assert.equal(gasDropFormPlan(null, 100).show, false)
assert.equal(gasDropFormPlan({ ...on, offer: 'paused' }, 100).show, false)
assert.equal(gasDropFormPlan({ ...on, offer: 'sold-out' }, 100).show, false)
assert.deepEqual(gasDropFormPlan({ ...on, recipient: { state: 'eligible' } }, 100), { show: true, register: true, line: '✓ This wallet qualifies.', tone: 'ok' })
assert.equal(gasDropFormPlan({ ...on, recipient: { state: 'eligible' } }, 10).register, false)
assert.equal(gasDropFormPlan({ ...on, recipient: { state: 'eligible' } }, 10).line, 'Bridge at least $25 to qualify.')
assert.equal(gasDropFormPlan({ ...on, recipient: { state: 'has-pls' } }, 100).register, false)
assert.equal(gasDropFormPlan({ ...on, recipient: { state: 'recipient-claimed' } }, 100).register, false)
assert.equal(gasDropFormPlan({ ...on, offer: 'daily-limit' }, 100).register, false)
assert.equal(gasDropFormPlan({ ...on, recipient: { state: 'unknown' } }, null).register, true, 'unknown → let the server decide')
ok('bridge form plan: qualifies / under $25 / already has PLS / claimed / used up today')

const entry = { status: 'registered' as const }
assert.deepEqual(mapClaimResponse(entry, { status: 'sent', dropTxHash: tx(7), amountPls: '3,000' }, 5), { status: 'sent', dropTxHash: tx(7), amountPls: '3,000', checkedAt: 5 })
assert.equal(mapClaimResponse(entry, { status: 'pending', reason: 'pending', message: 'm' }, 5).attempts, 1)
assert.equal(mapClaimResponse(entry, { status: 'ineligible', reason: 'has-pls', message: 'm' }, 5).status, 'ineligible')
assert.equal(nextAttemptDue({ status: 'registered' }, 0), true)
assert.equal(nextAttemptDue({ status: 'waiting', checkedAt: 1_000, attempts: 1 }, 40_999), false)
assert.equal(nextAttemptDue({ status: 'waiting', checkedAt: 1_000, attempts: 1 }, 41_000), true)
assert.equal(nextAttemptDue({ status: 'waiting', checkedAt: 1_000, attempts: 40 }, 10 ** 9), false)
assert.equal(nextAttemptDue({ status: 'sent', dropTxHash: tx(1) }, 10 ** 9), false)
ok('tracker claim state + backoff')

const stored = sanitizeBridge({
  ethTxHash: tx(1), asset: 'USDC', amount: '1', expected: '1', sender: ALICE, recipient: ALICE, submittedAt: 1, status: 'arrived',
  gasDrop: { status: 'sent', dropTxHash: tx(2), amountPls: '3,000', message: '<b>x</b>' }
})
assert.deepEqual(stored?.gasDrop, { status: 'sent', dropTxHash: tx(2), amountPls: '3,000', message: '<b>x</b>' })
assert.equal(sanitizeBridge({ ethTxHash: tx(1), asset: 'USDC', amount: '1', expected: '1', sender: ALICE, recipient: ALICE, submittedAt: 1, status: 'arrived', gasDrop: { status: 'sent' } })?.gasDrop?.status, 'waiting', '"sent" without hash is re-checked')
assert.equal(sanitizeBridge({ ethTxHash: tx(1), asset: 'USDC', amount: '1', expected: '1', sender: ALICE, recipient: ALICE, submittedAt: 1, status: 'arrived', gasDrop: { status: 'hacked' } })?.gasDrop, undefined)
ok('bridge store keeps a sanitized gasDrop entry')

// Public wording never mentions fees.
const FORBIDDEN = /fee|0\.3|30 ?bps|router|split|treasury/i
const copy = [
  ...Object.values(GAS_DROP_REASONS).map((r) => r.text),
  GAS_DROP_COPY.offer('3,000', 25),
  GAS_DROP_COPY.rules,
  GAS_DROP_COPY.sending,
  GAS_DROP_COPY.sent('3,000'),
  ...(['eligible', 'has-pls', 'recipient-claimed', 'contract-recipient', 'unknown'] as const).map((state) => gasDropFormPlan({ ...on, recipient: { state } }, 100).line),
  gasDropFormPlan({ ...on, offer: 'daily-limit' }, 100).line,
  gasDropFormPlan({ ...on }, 1).line
]
for (const text of copy) assert.ok(!FORBIDDEN.test(text), `forbidden wording: ${text}`)
const page = readFileSync(new URL('../src/pages/BridgePage.tsx', import.meta.url), 'utf8')
const gasUi = page.slice(page.indexOf('function GasDropOffer'), page.indexOf('const BRIDGE_CSS'))
assert.ok(gasUi.length > 200 && !FORBIDDEN.test(gasUi), 'gas drop components have no fee wording')
assert.equal(GAS_DROP_COPY.offer('3,000', 25), 'New to PulseChain? Bridge $25+ and we’ll send ~3,000 PLS for gas so you can make your first swaps.')
ok('public copy never mentions fees')

// Bridge calls carry the marker; cron is scheduled.
assert.equal((page.match(/dataSuffix: GAS_DROP_MARKER/g) ?? []).length, 2, 'both bridge writes carry the marker')
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { crons?: { path: string; schedule: string }[] }
assert.deepEqual(vercel.crons, [{ path: '/api/gas-drop/sweep', schedule: '*/5 * * * *' }])
ok('both bridge writes send dataSuffix; cron sweep every 5 min (Pro plan)')

// ------------------------------------------------------------------ store contract
// Same assertions against MemoryStore and, when GAS_DROP_TEST_KV_URL/_TOKEN point at an
// Upstash-compatible REST endpoint, against real Redis. Keys use a random "gdtest:" prefix
// so this never touches gas-drop state.
async function storeContract(name: string, store: GasDropStore) {
  const p = `gdtest:${Math.random().toString(36).slice(2)}:`
  assert.equal(await store.set(`${p}a`, '1', { nx: true }), true)
  assert.equal(await store.set(`${p}a`, '2', { nx: true }), false)
  assert.equal(await store.get(`${p}a`), '1')
  assert.equal(await store.delIfEquals(`${p}a`, 'nope'), false)
  assert.equal(await store.delIfEquals(`${p}a`, '1'), true)
  assert.equal(await store.get(`${p}a`), null)
  assert.equal(await store.set(`${p}ttl`, 'x', { ttlMs: 60_000 }), true)
  assert.equal(await store.incrBy(`${p}n`, 3000, 120_000), 3000)
  assert.equal(await store.incrBy(`${p}n`, 3000, 120_000), 6000)
  await store.zadd(`${p}z`, 30, 'c')
  await store.zadd(`${p}z`, 10, 'a')
  await store.zadd(`${p}z`, 20, 'b')
  await store.zadd(`${p}z`, 99, 'a', { nx: true }) // NX keeps the original score
  assert.deepEqual(await store.zrangeByScore(`${p}z`, 0, 25, 10), ['a', 'b'])
  assert.deepEqual(await store.zrangeByScore(`${p}z`, 0, 100, 2), ['a', 'b'])
  assert.equal(await store.zcard(`${p}z`), 3)
  await store.zrem(`${p}z`, 'a')
  assert.equal(await store.zcard(`${p}z`), 2)
  for (const k of ['ttl', 'n', 'z']) await store.del(`${p}${k}`)
  ok(`store contract (${name}): SET NX/PX, compare-and-delete, INCRBY+TTL, sorted-set queue`)
}
await storeContract('memory', new MemoryStore())
if (process.env.GAS_DROP_TEST_KV_URL && process.env.GAS_DROP_TEST_KV_TOKEN) {
  await storeContract('upstash REST', new UpstashStore(process.env.GAS_DROP_TEST_KV_URL, process.env.GAS_DROP_TEST_KV_TOKEN))
}

// ------------------------------------------------------------------ mainnet (read-only)
if (OFFLINE) {
  console.log('mainnet checks skipped (--offline)')
} else {
  console.log('mainnet (read-only)')
  const ETH_RPC = process.env.ETH_RPC || 'https://ethereum.publicnode.com'
  const eth = createPublicClient({ transport: http(ETH_RPC, { timeout: 15_000, retryCount: 2 }) })
  const RICH = getAddress('0x00000000000000000000000000000000000b1d9e') // arbitrary EOA; balance set by state override
  const override = [{ address: RICH, balance: parseEther('10') }]

  const plain = await eth.call({ account: RICH, to: PULSECHAIN_BRIDGE.wethRouter, data: nativeData, value: parseEther('0.05'), stateOverride: override })
  const marked = await eth.call({ account: RICH, to: PULSECHAIN_BRIDGE.wethRouter, data: nativeMarked, value: parseEther('0.05'), stateOverride: override })
  assert.deepEqual(marked, plain)
  const gasPlain = await eth.estimateGas({ account: RICH, to: PULSECHAIN_BRIDGE.wethRouter, data: nativeData, value: parseEther('0.05'), stateOverride: override })
  const gasMarked = await eth.estimateGas({ account: RICH, to: PULSECHAIN_BRIDGE.wethRouter, data: nativeMarked, value: parseEther('0.05'), stateOverride: override })
  assert.ok(gasMarked > gasPlain && gasMarked - gasPlain < 1_000n, `marker costs < 1k gas (${gasPlain} → ${gasMarked})`)
  ok(`wrapAndRelayTokens(0.05 ETH) with marker succeeds like the plain call (gas ${gasPlain} → ${gasMarked}, +${gasMarked - gasPlain})`)

  const revertOf = async (data: Hex) => {
    try {
      await eth.call({ account: RICH, to: PULSECHAIN_BRIDGE.foreignMediator, data })
      return 'no revert'
    } catch (err) {
      return String((err as { details?: string; shortMessage?: string }).details ?? (err as Error).message).split('\n')[0]
    }
  }
  const revertPlain = await revertOf(erc20Data)
  const revertMarked = await revertOf(erc20Marked)
  assert.match(revertPlain, /allowance/i)
  assert.equal(revertMarked, revertPlain)
  const revertCut = await revertOf(sliceHex(erc20Data, 0, (erc20Data.length - 2) / 2 - 1))
  assert.notEqual(revertCut, revertPlain, 'truncated calldata is rejected earlier (decoder)')
  ok(`relayTokens(USDC, 50) with marker decodes and reaches the same revert as plain: "${revertPlain}"`)

  // Real bridges (no marker — they predate it): full verification path minus the marker.
  const rpc = createRpcChain({ env: { ETH_RPC } })
  const REAL = [
    { hash: '0x2f0bd2938654c40382164669e48bdfcb14739eb209fa261eaa3de00c517c796b' as Hex, asset: 'USDC' },
    { hash: '0x4106455bd90e7926782376d5e97f2187cd784853d62dfb50d0d784855d4b0b0b' as Hex, asset: 'ETH' }
  ]
  for (const real of REAL) {
    const full = await rpc.inspectBridge(real.hash)
    assert.equal(full.kind, 'ok', `${real.asset} bridge verified`)
    if (full.kind !== 'ok') continue
    assert.equal(full.facts.asset.key, real.asset)
    assert.equal(full.facts.hasMarker, false)
    const txn = await eth.getTransaction({ hash: real.hash })
    if (real.asset === 'ETH') assert.equal(full.facts.sender, getAddress(txn.from), 'ETH sender = signer, not the WETH router')
    assert.notEqual(full.facts.sender, PULSECHAIN_BRIDGE.wethRouter)
    const gated = await rpc.verifyBridge(real.hash)
    assert.deepEqual(gated, { kind: 'final', reason: 'no-marker' }, 'unmarked bridge is refused')
    const price = await rpc.priceUsd(full.facts.asset)
    const usd = receivedUsd(full.facts.asset.key, full.facts.received, full.facts.asset.decimals, price)
    ok(
      `${real.asset} bridge ${real.hash.slice(0, 10)}…: recipient ${full.facts.recipient.slice(0, 8)}… received ${full.facts.received} (~$${usd?.toFixed(2)}), sender ${full.facts.sender.slice(0, 8)}…; refused without marker`
    )
  }
  const ethUsd = await rpc.priceUsd(ETH)
  const hexUsd = await rpc.priceUsd(HEX_ASSET)
  assert.ok(ethUsd != null && ethUsd > 100 && ethUsd < 100_000, `ETH price ${ethUsd}`)
  assert.ok(hexUsd != null && hexUsd > 0.00001 && hexUsd < 10, `HEX price ${hexUsd}`)
  ok(`prices: ETH $${ethUsd?.toFixed(2)} (Chainlink), HEX $${hexUsd?.toPrecision(4)} (Uniswap V2, conservative)`)
  const med = await rpc.recipientState(PULSECHAIN_BRIDGE.homeMediator)
  assert.equal(med.isContract, true)
  ok('recipientState detects contracts on PulseChain')
  assert.ok(BRIDGE_ASSETS.length === 5)
}

console.log(`\ncheck-gas-drop: ${passed} checks passed`)
