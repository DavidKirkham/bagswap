/**
 * Bridges started in this browser (both directions), persisted in localStorage
 * under one key so the tracker survives reloads. Amounts are stored as decimal
 * strings (bigint-safe).
 *  - Ethereum → PulseChain entries (PendingBridge) have no `direction` field (backwards compatible)
 *    and are keyed by their Ethereum tx hash.
 *  - PulseChain → Ethereum entries (ReverseBridge) have direction 'pls-to-eth' and are keyed by
 *    their PulseChain tx hash; the claim tx on Ethereum is `claimTxHash`.
 */
import { BRIDGE_ASSETS, type BridgeAssetKey } from '../config/bridge.ts'
import type { ReverseStatus } from './bridgeReverse.ts'
import type { GasDropEntry, GasDropEntryStatus } from './gasDrop.ts'

export type { GasDropEntry, GasDropEntryStatus }

export type BridgeStatus = 'submitted' | 'waiting' | 'arrived' | 'failed'

export type PendingBridge = {
  /** Ethereum tx hash (updated if the wallet speeds up / replaces it). */
  ethTxHash: `0x${string}`
  asset: BridgeAssetKey
  /** Raw amount sent on Ethereum. */
  amount: string
  /** Raw amount expected on PulseChain after the bridge fee (fee read at submit time). */
  expected: string
  sender: `0x${string}`
  recipient: `0x${string}`
  submittedAt: number
  status: BridgeStatus
  ethBlock?: string
  messageId?: `0x${string}`
  pulseTxHash?: `0x${string}`
  arrivedAt?: number
  error?: string
  /** Free gas on arrival (bagswap.me web only). Absent = not offered for this bridge. */
  gasDrop?: GasDropEntry
}

export type ReverseBridge = {
  direction: 'pls-to-eth'
  /** PulseChain tx hash (updated if the wallet speeds up / replaces it). */
  pulseTxHash: `0x${string}`
  asset: BridgeAssetKey
  /** Raw amount sent on PulseChain. */
  amount: string
  /** Raw amount released on Ethereum after the PulseChain bridge fee. */
  expected: string
  sender: `0x${string}`
  /** Final recipient on Ethereum. */
  recipient: `0x${string}`
  /** WETH-from-Ethereum sent back as native ETH through the WETH router. */
  unwrapEth: boolean
  submittedAt: number
  status: ReverseStatus
  pulseBlock?: string
  messageId?: `0x${string}`
  /** AMB encodedData from UserRequestForSignature (what the claim submits). */
  message?: `0x${string}`
  signatures?: number
  requiredSignatures?: number
  readyAt?: number
  claimTxHash?: `0x${string}`
  claimedAt?: number
  /** Added from a pasted PulseChain tx hash rather than sent from this browser. */
  recovered?: boolean
  error?: string
}

export type StoredBridge = PendingBridge | ReverseBridge

export function isReverse(item: StoredBridge): item is ReverseBridge {
  return (item as ReverseBridge).direction === 'pls-to-eth'
}

export function isForward(item: StoredBridge): item is PendingBridge {
  return !isReverse(item)
}

/** Source-chain tx hash: the store key for either direction. */
export function bridgeKey(item: StoredBridge): string {
  return (isReverse(item) ? item.pulseTxHash : item.ethTxHash).toLowerCase()
}

export const BRIDGE_STORE_KEY = 'bagswap.bridges'
const MAX_ITEMS = 25
const HASH = /^0x[0-9a-fA-F]{64}$/
const ADDR = /^0x[0-9a-fA-F]{40}$/
const UINT = /^\d{1,78}$/
const STATUSES: BridgeStatus[] = ['submitted', 'waiting', 'arrived', 'failed']
const REVERSE_STATUSES: ReverseStatus[] = ['sent', 'signing', 'ready', 'claiming', 'claimed', 'failed']
const MESSAGE = /^0x(?:[0-9a-fA-F]{2}){79,2048}$/
const ASSET_KEYS = new Set<string>(BRIDGE_ASSETS.map((asset) => asset.key))
const GAS_DROP_STATUSES: GasDropEntryStatus[] = ['registered', 'waiting', 'sent', 'ineligible']

export function sanitizeGasDrop(value: unknown): GasDropEntry | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.status !== 'string' || !GAS_DROP_STATUSES.includes(v.status as GasDropEntryStatus)) return null
  const out: GasDropEntry = { status: v.status as GasDropEntryStatus }
  if (typeof v.dropTxHash === 'string' && HASH.test(v.dropTxHash)) out.dropTxHash = v.dropTxHash as `0x${string}`
  if (typeof v.amountPls === 'string' && /^[\d,]{1,20}$/.test(v.amountPls)) out.amountPls = v.amountPls
  if (typeof v.message === 'string') out.message = v.message.slice(0, 200)
  if (typeof v.checkedAt === 'number' && Number.isFinite(v.checkedAt)) out.checkedAt = v.checkedAt
  if (typeof v.attempts === 'number' && Number.isInteger(v.attempts) && v.attempts >= 0) out.attempts = Math.min(v.attempts, 1000)
  // "sent" without a hash is not trustworthy; ask the server again.
  if (out.status === 'sent' && !out.dropTxHash) out.status = 'waiting'
  return out
}

/** Drop anything malformed — localStorage is user-editable. */
export function sanitizeReverse(value: unknown): ReverseBridge | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (v.direction !== 'pls-to-eth') return null
  if (typeof v.pulseTxHash !== 'string' || !HASH.test(v.pulseTxHash)) return null
  if (typeof v.asset !== 'string' || !ASSET_KEYS.has(v.asset)) return null
  if (typeof v.amount !== 'string' || !UINT.test(v.amount)) return null
  if (typeof v.sender !== 'string' || !ADDR.test(v.sender)) return null
  if (typeof v.recipient !== 'string' || !ADDR.test(v.recipient)) return null
  if (typeof v.submittedAt !== 'number' || !Number.isFinite(v.submittedAt)) return null
  if (typeof v.status !== 'string' || !REVERSE_STATUSES.includes(v.status as ReverseStatus)) return null
  const out: ReverseBridge = {
    direction: 'pls-to-eth',
    pulseTxHash: v.pulseTxHash as `0x${string}`,
    asset: v.asset as BridgeAssetKey,
    amount: v.amount,
    expected: typeof v.expected === 'string' && UINT.test(v.expected) ? v.expected : v.amount,
    sender: v.sender as `0x${string}`,
    recipient: v.recipient as `0x${string}`,
    unwrapEth: v.unwrapEth === true && v.asset === 'ETH',
    submittedAt: v.submittedAt,
    status: v.status as ReverseStatus
  }
  if (typeof v.pulseBlock === 'string' && UINT.test(v.pulseBlock)) out.pulseBlock = v.pulseBlock
  if (typeof v.messageId === 'string' && HASH.test(v.messageId)) out.messageId = v.messageId as `0x${string}`
  if (typeof v.message === 'string' && MESSAGE.test(v.message)) out.message = v.message as `0x${string}`
  if (typeof v.signatures === 'number' && Number.isInteger(v.signatures) && v.signatures >= 0 && v.signatures < 256) {
    out.signatures = v.signatures
  }
  if (
    typeof v.requiredSignatures === 'number' &&
    Number.isInteger(v.requiredSignatures) &&
    v.requiredSignatures > 0 &&
    v.requiredSignatures < 256
  ) {
    out.requiredSignatures = v.requiredSignatures
  }
  if (typeof v.readyAt === 'number' && Number.isFinite(v.readyAt)) out.readyAt = v.readyAt
  if (typeof v.claimTxHash === 'string' && HASH.test(v.claimTxHash)) out.claimTxHash = v.claimTxHash as `0x${string}`
  if (typeof v.claimedAt === 'number' && Number.isFinite(v.claimedAt)) out.claimedAt = v.claimedAt
  if (v.recovered === true) out.recovered = true
  if (typeof v.error === 'string') out.error = v.error.slice(0, 300)
  // A claim in flight needs its hash; without it fall back to "ready" so the user can claim again.
  if (out.status === 'claiming' && !out.claimTxHash) out.status = 'ready'
  // Anything past "sent" needs the message to claim with; re-read it from the receipt.
  if ((out.status === 'signing' || out.status === 'ready' || out.status === 'claiming') && (!out.message || !out.messageId)) {
    out.status = 'sent'
  }
  return out
}

/** Drop anything malformed — localStorage is user-editable. */
export function sanitizeStored(value: unknown): StoredBridge | null {
  if (value && typeof value === 'object' && (value as Record<string, unknown>).direction === 'pls-to-eth') {
    return sanitizeReverse(value)
  }
  return sanitizeBridge(value)
}

/** Ethereum → PulseChain entry. */
export function sanitizeBridge(value: unknown): PendingBridge | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (v.direction !== undefined && v.direction !== 'eth-to-pls') return null
  if (typeof v.ethTxHash !== 'string' || !HASH.test(v.ethTxHash)) return null
  if (typeof v.asset !== 'string' || !ASSET_KEYS.has(v.asset)) return null
  if (typeof v.amount !== 'string' || !UINT.test(v.amount)) return null
  if (typeof v.sender !== 'string' || !ADDR.test(v.sender)) return null
  if (typeof v.recipient !== 'string' || !ADDR.test(v.recipient)) return null
  if (typeof v.submittedAt !== 'number' || !Number.isFinite(v.submittedAt)) return null
  if (typeof v.status !== 'string' || !STATUSES.includes(v.status as BridgeStatus)) return null
  const out: PendingBridge = {
    ethTxHash: v.ethTxHash as `0x${string}`,
    asset: v.asset as BridgeAssetKey,
    amount: v.amount,
    expected: typeof v.expected === 'string' && UINT.test(v.expected) ? v.expected : v.amount,
    sender: v.sender as `0x${string}`,
    recipient: v.recipient as `0x${string}`,
    submittedAt: v.submittedAt,
    status: v.status as BridgeStatus
  }
  if (typeof v.ethBlock === 'string' && UINT.test(v.ethBlock)) out.ethBlock = v.ethBlock
  if (typeof v.messageId === 'string' && HASH.test(v.messageId)) out.messageId = v.messageId as `0x${string}`
  if (typeof v.pulseTxHash === 'string' && HASH.test(v.pulseTxHash)) out.pulseTxHash = v.pulseTxHash as `0x${string}`
  if (typeof v.arrivedAt === 'number' && Number.isFinite(v.arrivedAt)) out.arrivedAt = v.arrivedAt
  if (typeof v.error === 'string') out.error = v.error.slice(0, 300)
  const gasDrop = sanitizeGasDrop(v.gasDrop)
  if (gasDrop) out.gasDrop = gasDrop
  return out
}

export function parseBridges(raw: string | null): StoredBridge[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(sanitizeStored)
      .filter((item): item is StoredBridge => item !== null)
      .slice(0, MAX_ITEMS)
  } catch {
    return []
  }
}

/** Insert or merge by source tx hash, newest first. Open transfers are never evicted before finished ones. */
export function upsertInto<T extends StoredBridge>(list: StoredBridge[], entry: T): StoredBridge[] {
  const key = bridgeKey(entry)
  const prev = list.find((item) => bridgeKey(item) === key && isReverse(item) === isReverse(entry))
  if (prev) {
    const merged = { ...prev, ...entry } as StoredBridge
    return list.map((item) => (item === prev ? merged : item))
  }
  const next = [entry as StoredBridge, ...list.filter((item) => bridgeKey(item) !== key)]
  if (next.length <= MAX_ITEMS) return next
  // Over the cap: drop the oldest finished entries first so a pending claim is never lost.
  const finished = (item: StoredBridge) =>
    isReverse(item) ? item.status === 'claimed' || item.status === 'failed' : item.status === 'arrived' || item.status === 'failed'
  const out = [...next]
  for (let i = out.length - 1; i >= 0 && out.length > MAX_ITEMS; i -= 1) if (finished(out[i])) out.splice(i, 1)
  return out.slice(0, MAX_ITEMS)
}

/** Apply a patch to the entry with this source tx hash. */
export function patchInto(list: StoredBridge[], key: string, patch: Partial<PendingBridge> | Partial<ReverseBridge>): StoredBridge[] {
  const k = key.toLowerCase()
  if (!list.some((item) => bridgeKey(item) === k)) return list
  return list.map((item) => (bridgeKey(item) === k ? ({ ...item, ...patch } as StoredBridge) : item))
}

// --------------------------------------------------------- external store

const listeners = new Set<() => void>()
let snapshot: StoredBridge[] = []

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

snapshot = parseBridges(storage()?.getItem(BRIDGE_STORE_KEY) ?? null)

function commit(next: StoredBridge[]) {
  snapshot = next
  try {
    storage()?.setItem(BRIDGE_STORE_KEY, JSON.stringify(next))
  } catch {
    /* quota / private mode */
  }
  listeners.forEach((listener) => listener())
}

export function listBridges(): StoredBridge[] {
  return snapshot
}

export function getBridge(key: string): StoredBridge | undefined {
  const k = key.toLowerCase()
  return snapshot.find((item) => bridgeKey(item) === k)
}

export function saveBridge(entry: StoredBridge) {
  commit(upsertInto(snapshot, entry))
}

/** Patch by source tx hash (Ethereum hash for Ethereum → PulseChain, PulseChain hash for the reverse). */
export function patchBridge(key: string, patch: Partial<PendingBridge> | Partial<ReverseBridge>) {
  const next = patchInto(snapshot, key, patch)
  if (next !== snapshot) commit(next)
}

/** Wallet sped up / replaced the source tx: move the entry to the new hash. */
export function replaceBridgeHash(oldHash: string, newHash: `0x${string}`) {
  const key = oldHash.toLowerCase()
  commit(
    snapshot.map((item) => {
      if (bridgeKey(item) !== key) return item
      return isReverse(item) ? { ...item, pulseTxHash: newHash } : { ...item, ethTxHash: newHash }
    })
  )
}

export function removeBridge(key: string) {
  const k = key.toLowerCase()
  commit(snapshot.filter((item) => bridgeKey(item) !== k))
}

export function subscribeBridges(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key !== BRIDGE_STORE_KEY) return
    snapshot = parseBridges(event.newValue)
    listener()
  }
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}
