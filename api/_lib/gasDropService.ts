/**
 * Gas drop orchestration: config from env, claim (verify → rules → lock → send → record),
 * register (queue for the scheduled sweep), status (offer + recipient pre-check) and sweep.
 * Store, chain and clock are injected so scripts/check-gas-drop.ts can run the whole flow.
 */
import { createHash, randomUUID } from 'node:crypto'
import { getAddress, isAddress, parseEther, type Hex } from 'viem'
import {
  GAS_DROP_DEFAULTS,
  GAS_DROP_REASONS,
  evaluateEligibility,
  formatPls,
  isFinalReason,
  offerState,
  receivedUsd,
  utcDay,
  type GasDropClaimResponse,
  type GasDropConfig,
  type GasDropReason,
  type GasDropStatusResponse
} from '../../src/lib/gasDrop.js'
import type { GasDropChain } from './gasDropChain.js'
import type { GasDropStore } from './gasDropStore.js'

const WEI_PER_PLS = 10n ** 18n
const DAY_MS = 86_400_000
const LOCK_MS = 60_000
const QUEUE_MAX = 5_000
/** Sweep only picks up registrations at least this old (the page usually claims first). */
const SWEEP_MIN_AGE_MS = 2 * 60_000

export const KEYS = {
  tx: (h: string) => `gd:tx:${h.toLowerCase()}`,
  recipient: (a: string) => `gd:recipient:${a.toLowerCase()}`,
  sender: (a: string) => `gd:sender:${a.toLowerCase()}`,
  day: (d: string) => `gd:day:${d}`,
  spent: 'gd:spent-pls',
  lock: 'gd:lock',
  pending: 'gd:pending',
  rate: (ipHash: string, bucket: string) => `gd:rl:${bucket}:${ipHash}`
} as const

export type TxRecord =
  | { status: 'sent'; recipient: Hex; sender: Hex; dropTxHash: Hex; amountPls: string; at: number }
  | { status: 'sending'; recipient: Hex; sender: Hex; at: number }
  | { status: 'ineligible'; reason: GasDropReason; at: number }

export type GasDropDeps = {
  config: GasDropConfig
  /** Offer is on, key present and store present. */
  operational: boolean
  store: GasDropStore | null
  chain: GasDropChain
  now?: () => number
  log?: (event: string, data: Record<string, unknown>) => void
}

// ------------------------------------------------------------------ config

function num(value: string | undefined, fallbackValue: number, min: number, max: number): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= min && n <= max ? n : fallbackValue
}

function pls(value: string | undefined, fallbackWei: bigint, maxPls: number): bigint {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 && n <= maxPls ? parseEther(String(n)) : fallbackWei
}

export function configFromEnv(env: Record<string, string | undefined> = process.env): GasDropConfig {
  const d = GAS_DROP_DEFAULTS
  return {
    enabled: (env.GAS_DROP_ENABLED ?? '').trim().toLowerCase() === 'true',
    dropWei: pls(env.GAS_DROP_PLS, d.dropWei, 100_000),
    minUsd: num(env.GAS_DROP_MIN_USD, d.minUsd, 1, 100_000),
    maxRecipientWei: pls(env.GAS_DROP_MAX_RECIPIENT_PLS, d.maxRecipientWei, 1_000_000),
    dailyCap: Math.floor(num(env.GAS_DROP_DAILY_CAP, d.dailyCap, 0, 100_000)),
    budgetWei: pls(env.GAS_DROP_BUDGET_PLS, d.budgetWei, 10_000_000_000),
    maxAgeSeconds: Math.floor(num(env.GAS_DROP_MAX_AGE_DAYS, 7, 1, 60) * 86_400),
    ipLimitPerHour: Math.floor(num(env.GAS_DROP_IP_LIMIT, d.ipLimitPerHour, 1, 10_000)),
    minWalletDrops: d.minWalletDrops
  }
}

/** Private key from env; anything malformed counts as "no key". Never logged. */
export function privateKeyFromEnv(env: Record<string, string | undefined> = process.env): Hex | null {
  const raw = (env.GAS_DROP_PRIVATE_KEY ?? '').trim()
  const key = raw.startsWith('0x') ? raw : `0x${raw}`
  return /^0x[0-9a-fA-F]{64}$/.test(key) ? (key as Hex) : null
}

// ------------------------------------------------------------------ helpers

export function normalizeHash(value: unknown): Hex | null {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value.trim()) ? (value.trim().toLowerCase() as Hex) : null
}

export function hashIp(ip: string, salt = process.env.GAS_DROP_IP_SALT ?? 'bagswap-gas-drop'): string {
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex').slice(0, 32)
}

/** Fixed-window per-IP limit. Returns false when over the limit. Store errors fail closed. */
export async function allowRequest(store: GasDropStore, ip: string, bucket: string, limitPerHour: number, now: number): Promise<boolean> {
  const hour = Math.floor(now / 3_600_000)
  try {
    const count = await store.incrBy(KEYS.rate(hashIp(ip), `${bucket}:${hour}`), 1, 2 * 3_600_000)
    return count <= limitPerHour
  } catch {
    return false
  }
}

function reply(status: 'pending' | 'ineligible' | 'retry', reason: GasDropReason): GasDropClaimResponse {
  return { status, reason, message: GAS_DROP_REASONS[reason].text }
}

async function readRecord(store: GasDropStore, ethTx: Hex): Promise<TxRecord | null> {
  const raw = await store.get(KEYS.tx(ethTx))
  if (!raw) return null
  try {
    return JSON.parse(raw) as TxRecord
  } catch {
    return null
  }
}

async function counters(store: GasDropStore, now: number) {
  const [day, spent] = await Promise.all([store.get(KEYS.day(utcDay(now))), store.get(KEYS.spent)])
  return { dropsToday: Number(day ?? 0) || 0, spentWei: BigInt(Number(spent ?? 0) || 0) * WEI_PER_PLS }
}

// ------------------------------------------------------------------ claim

export async function claimDrop(deps: GasDropDeps, ethTx: Hex): Promise<GasDropClaimResponse> {
  const { config, store, chain } = deps
  const now = deps.now ?? Date.now
  const log = deps.log ?? (() => undefined)
  if (!store) return reply('retry', 'unavailable')

  const existing = await readRecord(store, ethTx)
  if (existing?.status === 'sent') return { status: 'sent', dropTxHash: existing.dropTxHash, amountPls: existing.amountPls }
  if (existing?.status === 'ineligible') return reply('ineligible', existing.reason)
  if (existing?.status === 'sending') return reply('retry', 'busy')
  if (!deps.operational || !config.enabled) return reply('retry', 'paused')

  const finalize = async (reason: GasDropReason): Promise<GasDropClaimResponse> => {
    await store.set(KEYS.tx(ethTx), JSON.stringify({ status: 'ineligible', reason, at: now() } satisfies TxRecord))
    await store.zrem(KEYS.pending, ethTx)
    log('gas-drop.ineligible', { ethTx, reason })
    return reply('ineligible', reason)
  }
  const later = async (reason: GasDropReason, status: 'pending' | 'retry' = 'retry'): Promise<GasDropClaimResponse> => {
    await store.zadd(KEYS.pending, now(), ethTx, { nx: true })
    return reply(status, reason)
  }

  const check = await chain.verifyBridge(ethTx)
  if (check.kind === 'final') return finalize(check.reason)
  if (check.kind === 'pending') return later('pending', 'pending')
  const facts = check.facts

  const price = await chain.priceUsd(facts.asset)
  const usd = receivedUsd(facts.asset.key, facts.received, facts.asset.decimals, price)

  const gather = async () => {
    const [recipientState, walletBalanceWei, recipientClaimed, senderClaimed, count] = await Promise.all([
      chain.recipientState(facts.recipient),
      chain.walletBalance(),
      store.get(KEYS.recipient(facts.recipient)),
      store.get(KEYS.sender(facts.sender)),
      counters(store, now())
    ])
    return evaluateEligibility({
      config,
      operational: deps.operational,
      hasMarker: facts.hasMarker,
      ageSeconds: Math.floor(now() / 1000) - facts.ethTimestamp,
      receivedUsd: usd,
      recipientBalanceWei: recipientState.balanceWei,
      recipientIsContract: recipientState.isContract,
      recipientClaimed: recipientClaimed != null,
      senderClaimed: senderClaimed != null,
      dropsToday: count.dropsToday,
      spentWei: count.spentWei,
      walletBalanceWei,
      gasReserveWei: chain.gasReserveWei()
    })
  }

  const first = await gather()
  if (!first.ok) return isFinalReason(first.reason) ? finalize(first.reason) : later(first.reason)

  // One sender wallet → one sender at a time (nonces), and caps are re-checked under the lock.
  const lockToken = randomUUID()
  if (!(await store.set(KEYS.lock, lockToken, { nx: true, ttlMs: LOCK_MS }))) return later('busy')
  try {
    const again = await gather()
    if (!again.ok) return isFinalReason(again.reason) ? finalize(again.reason) : later(again.reason)

    if (!(await store.set(KEYS.recipient(facts.recipient), ethTx, { nx: true }))) return finalize('recipient-claimed')
    if (!(await store.set(KEYS.sender(facts.sender), ethTx, { nx: true }))) {
      await store.del(KEYS.recipient(facts.recipient))
      return finalize('sender-claimed')
    }
    await store.set(KEYS.tx(ethTx), JSON.stringify({ status: 'sending', recipient: facts.recipient, sender: facts.sender, at: now() } satisfies TxRecord))

    let dropTxHash: Hex
    try {
      dropTxHash = await chain.sendDrop(facts.recipient, config.dropWei)
    } catch (err) {
      // Nothing was broadcast: release the reservations so the bridge can be retried.
      await Promise.all([store.del(KEYS.recipient(facts.recipient)), store.del(KEYS.sender(facts.sender)), store.del(KEYS.tx(ethTx))])
      log('gas-drop.send-failed', { ethTx, error: err instanceof Error ? err.message.slice(0, 200) : 'unknown' })
      return later('unavailable')
    }

    const dropPls = Number(config.dropWei / WEI_PER_PLS)
    const record: TxRecord = { status: 'sent', recipient: facts.recipient, sender: facts.sender, dropTxHash, amountPls: formatPls(config.dropWei), at: now() }
    await Promise.all([
      store.set(KEYS.tx(ethTx), JSON.stringify(record)),
      store.incrBy(KEYS.day(utcDay(now())), 1, 3 * DAY_MS),
      store.incrBy(KEYS.spent, dropPls),
      store.zrem(KEYS.pending, ethTx)
    ])
    log('gas-drop.sent', { ethTx, dropTxHash, asset: facts.asset.key, usd: usd == null ? null : Math.round(usd) })
    return { status: 'sent', dropTxHash, amountPls: record.amountPls }
  } finally {
    await store.delIfEquals(KEYS.lock, lockToken).catch(() => false)
  }
}

// ------------------------------------------------------------------ register

export async function registerBridge(deps: GasDropDeps, ethTx: Hex): Promise<{ queued: boolean; reason?: GasDropReason }> {
  const { store, chain } = deps
  const now = deps.now ?? Date.now
  if (!store) return { queued: false, reason: 'unavailable' }
  if (!deps.operational || !deps.config.enabled) return { queued: false, reason: 'paused' }
  const existing = await readRecord(store, ethTx)
  if (existing) return { queued: false, reason: existing.status === 'ineligible' ? existing.reason : undefined }
  const marker = await chain.txHasMarker(ethTx)
  if (marker === false) return { queued: false, reason: 'no-marker' }
  if ((await store.zcard(KEYS.pending)) >= QUEUE_MAX) return { queued: false, reason: 'busy' }
  await store.zadd(KEYS.pending, now(), ethTx, { nx: true })
  return { queued: true }
}

// ------------------------------------------------------------------ status

export async function gasDropStatus(deps: GasDropDeps, recipientInput?: string | null): Promise<GasDropStatusResponse> {
  const { config, store, chain } = deps
  const now = deps.now ?? Date.now
  const base = { dropPls: formatPls(config.dropWei), minUsd: config.minUsd }
  if (!store || !deps.operational || !config.enabled) return { offer: 'paused', ...base }
  const [count, walletBalanceWei] = await Promise.all([counters(store, now()), chain.walletBalance()])
  const offer = offerState({ config, operational: deps.operational, ...count, walletBalanceWei, gasReserveWei: chain.gasReserveWei() })
  const out: GasDropStatusResponse = { offer, ...base }
  if (recipientInput && isAddress(recipientInput, { strict: false })) {
    const recipient = getAddress(recipientInput.toLowerCase())
    try {
      const [state, claimed] = await Promise.all([chain.recipientState(recipient), store.get(KEYS.recipient(recipient))])
      out.recipient = {
        state: claimed ? 'recipient-claimed' : state.isContract ? 'contract-recipient' : state.balanceWei >= config.maxRecipientWei ? 'has-pls' : 'eligible'
      }
    } catch {
      out.recipient = { state: 'unknown' }
    }
  }
  return out
}

// ------------------------------------------------------------------ sweep

/** Retry queued bridges (users who closed the tab). Bounded by count and time. */
export async function sweepPending(deps: GasDropDeps, opts: { limit?: number; budgetMs?: number } = {}) {
  const { store, config } = deps
  const now = deps.now ?? Date.now
  const summary = { checked: 0, sent: 0, ineligible: 0, waiting: 0, expired: 0 }
  if (!store || !deps.operational || !config.enabled) return summary
  const started = now()
  // Registrations older than the max bridge age (+1 day slack) can never qualify.
  const stale = await store.zrangeByScore(KEYS.pending, 0, started - (config.maxAgeSeconds * 1000 + DAY_MS), 200)
  for (const hash of stale) {
    await store.zrem(KEYS.pending, hash)
    summary.expired += 1
  }
  const due = await store.zrangeByScore(KEYS.pending, 0, started - SWEEP_MIN_AGE_MS, opts.limit ?? 20)
  for (const hash of due) {
    if (now() - started > (opts.budgetMs ?? 40_000)) break
    const ethTx = normalizeHash(hash)
    if (!ethTx) {
      await store.zrem(KEYS.pending, hash)
      continue
    }
    summary.checked += 1
    try {
      const result = await claimDrop(deps, ethTx)
      if (result.status === 'sent') summary.sent += 1
      else if (result.status === 'ineligible') summary.ineligible += 1
      else summary.waiting += 1
      // Global limits: nothing else will succeed in this run either.
      if (result.status === 'retry' && (result.reason === 'daily-limit' || result.reason === 'sold-out' || result.reason === 'paused')) break
    } catch {
      summary.waiting += 1
    }
  }
  return summary
}
