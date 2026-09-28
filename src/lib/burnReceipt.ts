/**
 * Burn receipts: read a confirmed BagSwapFeeRouter swap and describe it for the
 * shareable receipt card, the /receipt/:tx page, and the post-swap share panel.
 *
 * Pure module: imports only viem (no `@/` alias, no import.meta.env, no relative
 * imports) so the browser bundle, the Vercel functions in /api, and the Node checks in
 * scripts/check-burn-receipt.ts all run the same code.
 *
 * Source of truth is the receipt itself:
 *  - FeeSettled.ybacOut = YBAC that actually reached 0x…dEaD in this tx (dead-address
 *    balance delta measured by the contract). Only meaningful when FeeSettled.burned.
 *    FeeSettled.burnAmount is in *input-token* units and is never shown.
 *  - SwapExecuted.tokenIn / tokenOut = the pair (address(0) = native PLS).
 * Only logs emitted by the BagSwap fee router address count.
 *
 * Public copy built here (tweet, titles, descriptions) talks about the YBAC burned and
 * swapping on BagSwap only. The checks in scripts/check-burn-receipt.ts fail the build
 * if any of it mentions fees, rates, the router or a split.
 */
import { decodeEventLog, formatUnits, getAddress, isAddress } from 'viem'

/** BagSwapFeeRouter on PulseChain (369), EIP-55 checksummed. */
export const BAGSWAP_FEE_ROUTER = '0xa1101Fd313FaaB56594121634acAd9C7E8e6aCe6' as const
export const PULSECHAIN_CHAIN_ID = 369
export const RECEIPT_SITE_ORIGIN = 'https://bagswap.me'
export const PULSESCAN_TX = 'https://scan.pulsechain.com/tx/'
/** Bump when the card design changes so X and CDNs fetch a fresh image. */
export const RECEIPT_IMAGE_VERSION = '1'

const YBAC_DECIMALS = 18
const ZERO = '0x0000000000000000000000000000000000000000'

/**
 * Tokens the card may name. Mirrors public/tokenlist.json (checked in the tests) plus
 * native PLS. Anything else renders as a shortened address: an arbitrary on-chain
 * symbol() string must never appear on a bagswap.me-branded card.
 */
export const RECEIPT_TOKENS: Readonly<Record<string, { symbol: string; decimals: number }>> = {
  [ZERO]: { symbol: 'PLS', decimals: 18 },
  '0xa1077a294dde1b09bb078844df40758a5d0f9a27': { symbol: 'WPLS', decimals: 18 },
  '0x95b303987a60c71504d99aa1b13b4da07b0790ab': { symbol: 'PLSX', decimals: 18 },
  '0x2fa878ab3f87cc1c9737fc071108f904c0b0c95d': { symbol: 'INC', decimals: 18 },
  '0x2b591e99afe9f32eaa6214f7b7629768c40eeb39': { symbol: 'HEX', decimals: 8 },
  '0x57fde0a71132198bbec939b98976993d8d89d225': { symbol: 'eHEX', decimals: 8 },
  '0xefd766ccb38eaf1dfd701853bfce31359239f305': { symbol: 'DAI', decimals: 18 },
  '0x15d38573d2feeb82e7ad5187ab8c1d52810b1f07': { symbol: 'USDC', decimals: 6 },
  '0x0cb6f5a34ad42ec934882a05265a7d5f59b51a2f': { symbol: 'USDT', decimals: 6 },
  '0x02dcdd04e3f455d838cd1249292c58f3b79e3c3c': { symbol: 'WETH', decimals: 18 },
  '0xb17d901469b9208b17d916112988a3fed19b5ca1': { symbol: 'WBTC', decimals: 8 },
  '0x78706ccf8c2f47e18d28964de3686e4fe31de2c4': { symbol: 'YBAC', decimals: 18 }
}

const FEE_SETTLED_EVENT = {
  type: 'event',
  name: 'FeeSettled',
  inputs: [
    { name: 'payer', type: 'address', indexed: true },
    { name: 'tokenIn', type: 'address', indexed: true },
    { name: 'feeAmount', type: 'uint256', indexed: false },
    { name: 'treasuryAmount', type: 'uint256', indexed: false },
    { name: 'burnAmount', type: 'uint256', indexed: false },
    { name: 'ybacOut', type: 'uint256', indexed: false },
    { name: 'burned', type: 'bool', indexed: false }
  ]
} as const

const SWAP_EXECUTED_EVENT = {
  type: 'event',
  name: 'SwapExecuted',
  inputs: [
    { name: 'payer', type: 'address', indexed: true },
    { name: 'router', type: 'address', indexed: true },
    { name: 'recipient', type: 'address', indexed: true },
    { name: 'tokenIn', type: 'address', indexed: false },
    { name: 'tokenOut', type: 'address', indexed: false },
    { name: 'amountIn', type: 'uint256', indexed: false },
    { name: 'netIn', type: 'uint256', indexed: false },
    { name: 'amountOut', type: 'uint256', indexed: false }
  ]
} as const

const RECEIPT_ABI = [FEE_SETTLED_EVENT, SWAP_EXECUTED_EVENT] as const

export type Hex = `0x${string}`

export type ReceiptLike = {
  status: 'success' | 'reverted' | string
  logs: readonly { address: string; topics: readonly Hex[]; data: Hex }[]
}

export type BurnReceipt = {
  /** true when YBAC was burned in this swap; false = swap confirmed without a burn number. */
  burned: boolean
  /** Raw YBAC (18 decimals) that reached the dead address. 0n when `burned` is false. */
  ybacBurned: bigint
  tokenIn: Hex
  tokenOut: Hex
  inSymbol: string
  outSymbol: string
}

const TX_HASH = /^0x[0-9a-fA-F]{64}$/

export function isTxHash(value: unknown): value is Hex {
  return typeof value === 'string' && TX_HASH.test(value)
}

export function normalizeTxHash(value: string | null | undefined): Hex | null {
  const raw = (value ?? '').trim()
  return isTxHash(raw) ? (raw.toLowerCase() as Hex) : null
}

export function shortHex(value: string, head = 6, tail = 4): string {
  return value.length <= head + tail + 1 ? value : `${value.slice(0, head)}…${value.slice(-tail)}`
}

/** Allow-listed symbol, or a shortened checksummed address. Never an on-chain string. */
export function receiptSymbol(address: string): string {
  const known = RECEIPT_TOKENS[address.toLowerCase()]
  if (known) return known.symbol
  if (!isAddress(address, { strict: false })) return '?'
  return shortHex(getAddress(address.toLowerCase() as Hex))
}

/**
 * Parse a BagSwap fee-router swap. Returns null when the tx failed or is not a swap
 * through the BagSwap fee router (no FeeSettled + SwapExecuted from that address).
 */
export function parseBurnReceipt(receipt: ReceiptLike, router: string = BAGSWAP_FEE_ROUTER): BurnReceipt | null {
  if (receipt.status !== 'success') return null
  const routerLower = router.toLowerCase()
  let settled: { ybacOut: bigint; burned: boolean } | null = null
  let swap: { tokenIn: Hex; tokenOut: Hex } | null = null
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== routerLower || log.topics.length === 0) continue
    try {
      const decoded = decodeEventLog({
        abi: RECEIPT_ABI,
        topics: log.topics as [Hex, ...Hex[]],
        data: log.data
      })
      if (decoded.eventName === 'FeeSettled' && !settled) {
        settled = { ybacOut: decoded.args.ybacOut, burned: decoded.args.burned }
      } else if (decoded.eventName === 'SwapExecuted' && !swap) {
        swap = { tokenIn: decoded.args.tokenIn, tokenOut: decoded.args.tokenOut }
      }
    } catch {
      /* another router event (Paused, Rescued, …) */
    }
  }
  if (!settled || !swap) return null
  const burned = settled.burned && settled.ybacOut > 0n
  return {
    burned,
    ybacBurned: burned ? settled.ybacOut : 0n,
    tokenIn: swap.tokenIn,
    tokenOut: swap.tokenOut,
    inSymbol: receiptSymbol(swap.tokenIn),
    outSymbol: receiptSymbol(swap.tokenOut)
  }
}

function groupThousands(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/**
 * YBAC for display. ≥ 1: two decimals, rounded down, thousands grouped ("28.26", "1,204.50").
 * < 1: four significant digits, rounded down ("0.9099", "0.0001234"). Never "0.00" for a
 * real burn.
 */
export function formatYbac(raw: bigint): string {
  if (raw <= 0n) return '0'
  const text = formatUnits(raw, YBAC_DECIMALS)
  const [whole, frac = ''] = text.split('.')
  if (whole !== '0') {
    const two = (frac + '00').slice(0, 2)
    return `${groupThousands(whole)}.${two}`
  }
  const firstSig = frac.search(/[1-9]/)
  if (firstSig < 0) return '0'
  const digits = frac.slice(0, firstSig + 4).replace(/0+$/, '')
  return `0.${digits}`
}

export function receiptPath(tx: string): string {
  return `/receipt/${tx.toLowerCase()}`
}

export function receiptUrl(tx: string, origin: string = RECEIPT_SITE_ORIGIN): string {
  return `${origin.replace(/\/+$/, '')}${receiptPath(tx)}`
}

export function receiptImagePath(tx: string): string {
  return `/api/receipt-image?tx=${tx.toLowerCase()}&v=${RECEIPT_IMAGE_VERSION}`
}

export function pulseScanTxUrl(tx: string): string {
  return `${PULSESCAN_TX}${tx}`
}

/** Default post text. Burn + BagSwap only; the receipt link travels as the intent `url`. */
export function buildBurnTweet(args: { amount: string; inSymbol: string; outSymbol: string }): string {
  return `🔥 Just burned ${args.amount} YBAC swapping ${args.inSymbol} → ${args.outSymbol} on BagSwap. Swap on PulseChain at bagswap.me`
}

export function xIntentUrl(text: string, url: string): string {
  const params = new URLSearchParams({ text, url })
  return `https://x.com/intent/post?${params.toString()}`
}

export function receiptTweetUrl(tx: string, receipt: BurnReceipt, origin: string = RECEIPT_SITE_ORIGIN): string | null {
  if (!receipt.burned) return null
  const text = buildBurnTweet({
    amount: formatYbac(receipt.ybacBurned),
    inSymbol: receipt.inSymbol,
    outSymbol: receipt.outSymbol
  })
  return xIntentUrl(text, receiptUrl(tx, origin))
}

export type ReceiptMeta = { title: string; description: string }

/** Link-preview copy for /receipt/:tx. */
export function receiptMeta(receipt: BurnReceipt | null): ReceiptMeta {
  if (!receipt) {
    return {
      title: 'BagSwap receipt',
      description: 'Swap on PulseChain at bagswap.me.'
    }
  }
  const pair = `${receipt.inSymbol} → ${receipt.outSymbol}`
  if (!receipt.burned) {
    return {
      title: `Swap confirmed on BagSwap · ${pair}`,
      description: `${pair} swapped on BagSwap. Swap on PulseChain at bagswap.me.`
    }
  }
  const amount = formatYbac(receipt.ybacBurned)
  return {
    title: `🔥 ${amount} YBAC burned on BagSwap`,
    description: `${amount} YBAC burned swapping ${pair} on BagSwap. Swap on PulseChain at bagswap.me.`
  }
}

/** Download file name for the card. */
export function receiptFileName(tx: string): string {
  return `bagswap-burn-${tx.slice(2, 10).toLowerCase()}.png`
}

/**
 * Origin for receipt links and card images. The live site and Vercel previews use their
 * own origin, as does local `vercel dev`; the desktop app (file://) and anything else
 * use bagswap.me, where the receipt functions run.
 */
export function pickReceiptOrigin(location?: { protocol: string; hostname: string; origin: string } | null): string {
  if (!location) return RECEIPT_SITE_ORIGIN
  const host = location.hostname.toLowerCase()
  // Local `vercel dev` runs the receipt functions on the same origin.
  if (location.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1')) return location.origin
  if (location.protocol !== 'https:') return RECEIPT_SITE_ORIGIN
  if (host === 'bagswap.me' || host.endsWith('.bagswap.me') || host.endsWith('.vercel.app')) return location.origin
  return RECEIPT_SITE_ORIGIN
}
