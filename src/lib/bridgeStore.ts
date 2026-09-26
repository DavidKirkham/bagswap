/**
 * Pending Ethereum → PulseChain bridges, persisted in localStorage so the
 * tracker survives reloads. Amounts are stored as decimal strings (bigint-safe).
 */
import { BRIDGE_ASSETS, type BridgeAssetKey } from '../config/bridge.ts'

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
}

export const BRIDGE_STORE_KEY = 'bagswap.bridges'
const MAX_ITEMS = 25
const HASH = /^0x[0-9a-fA-F]{64}$/
const ADDR = /^0x[0-9a-fA-F]{40}$/
const UINT = /^\d{1,78}$/
const STATUSES: BridgeStatus[] = ['submitted', 'waiting', 'arrived', 'failed']
const ASSET_KEYS = new Set<string>(BRIDGE_ASSETS.map((asset) => asset.key))

/** Drop anything malformed — localStorage is user-editable. */
export function sanitizeBridge(value: unknown): PendingBridge | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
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
  return out
}

export function parseBridges(raw: string | null): PendingBridge[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(sanitizeBridge)
      .filter((item): item is PendingBridge => item !== null)
      .slice(0, MAX_ITEMS)
  } catch {
    return []
  }
}

/** Insert or merge by tx hash, newest first. */
export function upsertInto(list: PendingBridge[], entry: PendingBridge): PendingBridge[] {
  const key = entry.ethTxHash.toLowerCase()
  const prev = list.find((item) => item.ethTxHash.toLowerCase() === key)
  const merged = prev ? { ...prev, ...entry } : entry
  const rest = list.filter((item) => item.ethTxHash.toLowerCase() !== key)
  return (prev ? list.map((item) => (item.ethTxHash.toLowerCase() === key ? merged : item)) : [merged, ...rest]).slice(
    0,
    MAX_ITEMS
  )
}

// --------------------------------------------------------- external store

const listeners = new Set<() => void>()
let snapshot: PendingBridge[] = []

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

snapshot = parseBridges(storage()?.getItem(BRIDGE_STORE_KEY) ?? null)

function commit(next: PendingBridge[]) {
  snapshot = next
  try {
    storage()?.setItem(BRIDGE_STORE_KEY, JSON.stringify(next))
  } catch {
    /* quota / private mode */
  }
  listeners.forEach((listener) => listener())
}

export function listBridges(): PendingBridge[] {
  return snapshot
}

export function saveBridge(entry: PendingBridge) {
  commit(upsertInto(snapshot, entry))
}

export function patchBridge(ethTxHash: string, patch: Partial<PendingBridge>) {
  const key = ethTxHash.toLowerCase()
  const prev = snapshot.find((item) => item.ethTxHash.toLowerCase() === key)
  if (!prev) return
  commit(snapshot.map((item) => (item.ethTxHash.toLowerCase() === key ? { ...item, ...patch } : item)))
}

/** Wallet sped up / replaced the tx: move the entry to the new hash. */
export function replaceBridgeHash(oldHash: string, newHash: `0x${string}`) {
  const key = oldHash.toLowerCase()
  commit(snapshot.map((item) => (item.ethTxHash.toLowerCase() === key ? { ...item, ethTxHash: newHash } : item)))
}

export function removeBridge(ethTxHash: string) {
  const key = ethTxHash.toLowerCase()
  commit(snapshot.filter((item) => item.ethTxHash.toLowerCase() !== key))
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
