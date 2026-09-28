/**
 * Server-side receipt lookup for /api/receipt-image and /api/receipt-page.
 * Reads the tx receipt from PulseChain, parses it with the same module the UI uses,
 * and maps it to card data. Nothing from the request is trusted except the tx hash.
 */
import { createPublicClient, fallback, http } from 'viem'
import { parseBurnReceipt, shortHex, type BurnReceipt, type Hex } from '../../src/lib/burnReceipt.js'
import { cardDate, type CardData } from './card.js'

const DEFAULT_RPCS = ['https://rpc.pulsechain.com', 'https://pulsechain-rpc.publicnode.com']

function rpcUrls(): string[] {
  const configured = [process.env.PULSECHAIN_RPC, process.env.VITE_PULSECHAIN_RPC, process.env.VITE_PULSECHAIN_RPC_FALLBACK]
    .map((url) => url?.trim())
    .filter((url): url is string => Boolean(url && /^https:\/\//.test(url)))
  return [...new Set([...configured, ...DEFAULT_RPCS])]
}

let client: ReturnType<typeof createPublicClient> | null = null

function pulseClient() {
  if (!client) {
    client = createPublicClient({
      transport: fallback(rpcUrls().map((url) => http(url, { timeout: 4_000, retryCount: 1 })))
    })
  }
  return client
}

export type ReceiptLookup =
  | { status: 'ok'; receipt: BurnReceipt; timestamp: bigint | null }
  /** Tx exists and succeeded/failed but is not a BagSwap fee-router swap. */
  | { status: 'not-bagswap' }
  /** No receipt yet (unknown hash, pending tx, or RPC unavailable). Cache briefly. */
  | { status: 'missing' }

export async function lookupReceipt(tx: Hex): Promise<ReceiptLookup> {
  const rpc = pulseClient()
  let raw
  try {
    raw = await rpc.getTransactionReceipt({ hash: tx })
  } catch {
    return { status: 'missing' }
  }
  const receipt = parseBurnReceipt(raw)
  if (!receipt) return { status: 'not-bagswap' }
  let timestamp: bigint | null = null
  try {
    const block = await rpc.getBlock({ blockNumber: raw.blockNumber })
    timestamp = block.timestamp
  } catch {
    /* date is optional on the card */
  }
  return { status: 'ok', receipt, timestamp }
}

export function cardDataFor(tx: Hex, lookup: ReceiptLookup, amount: (raw: bigint) => string): CardData {
  const txShort = shortHex(tx, 8, 6)
  if (lookup.status !== 'ok') return { kind: 'missing', txShort }
  const { receipt, timestamp } = lookup
  const date = timestamp != null ? cardDate(timestamp) : undefined
  if (!receipt.burned) {
    return { kind: 'swap', inSymbol: receipt.inSymbol, outSymbol: receipt.outSymbol, txShort, date }
  }
  return {
    kind: 'burn',
    amount: amount(receipt.ybacBurned),
    inSymbol: receipt.inSymbol,
    outSymbol: receipt.outSymbol,
    txShort,
    date
  }
}

/** Confirmed receipts never change; unknown / pending ones are retried soon. */
export function cacheControl(lookup: ReceiptLookup): string {
  return lookup.status === 'missing'
    ? 'public, max-age=0, s-maxage=20'
    : 'public, max-age=86400, s-maxage=31536000, immutable'
}
