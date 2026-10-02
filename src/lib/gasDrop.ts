/**
 * Gas drop ("free gas on arrival") — shared, pure pieces used by the bridge page and by
 * the /api/gas-drop/* functions. Imports only viem so it runs in the browser, in Vercel
 * functions and under plain Node for scripts/check-gas-drop.ts.
 *
 * How it works: every Ethereum → PulseChain bridge built on bagswap.me carries a public
 * attribution marker at the end of its calldata (ERC-8021 schema 0, code "bagswap.me").
 * Solidity ignores trailing calldata, so the bridge call behaves exactly like the official
 * UI's (checked read-only on mainnet in scripts/check-gas-drop.ts). After the transfer
 * arrives, the server re-verifies everything on-chain and sends a small amount of PLS to
 * the PulseChain recipient named in the bridge's own TokensBridged event.
 *
 * The marker is attribution, not authentication — anyone can copy it — so the rules below
 * (minimum size, one per wallet, near-zero PLS balance, daily cap, budget) protect the budget.
 */
import { formatUnits, parseEther, type Hex } from 'viem'

// ------------------------------------------------------------------ marker

/** ERC-8021 suffix identifier (16 bytes). */
export const ERC8021_SUFFIX = '0x80218021802180218021802180218021' as const
/** Attribution code carried by bagswap.me bridge transactions. */
export const GAS_DROP_CODE = 'bagswap.me'

/**
 * ERC-8021 schema-0 data suffix: ascii("bagswap.me") ‖ len(0x0a) ‖ schema(0x00) ‖ ERC-8021 marker.
 * 28 bytes. Equal to ox `Attribution.toDataSuffix({ codes: ['bagswap.me'] })` (asserted in tests).
 */
export const GAS_DROP_MARKER: Hex = `0x${asciiHex(GAS_DROP_CODE)}${GAS_DROP_CODE.length.toString(16).padStart(2, '0')}00${ERC8021_SUFFIX.slice(2)}`

function asciiHex(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i += 1) out += text.charCodeAt(i).toString(16).padStart(2, '0')
  return out
}

/**
 * True when tx input contains the marker anywhere, byte-aligned. "Contains" rather than
 * "ends with" so Safe / ERC-4337 wallets that wrap our calldata inside their own still match.
 */
export function hasGasDropMarker(input: string | null | undefined): boolean {
  if (typeof input !== 'string' || !/^0x[0-9a-fA-F]*$/.test(input)) return false
  const body = input.slice(2).toLowerCase()
  const needle = GAS_DROP_MARKER.slice(2)
  for (let at = body.indexOf(needle); at !== -1; at = body.indexOf(needle, at + 1)) {
    if (at % 2 === 0) return true
  }
  return false
}

// ------------------------------------------------------------------ rules

export type GasDropConfig = {
  /** Master switch (GAS_DROP_ENABLED=true). Off unless explicitly enabled. */
  enabled: boolean
  /** PLS sent per drop, in wei. */
  dropWei: bigint
  /** Minimum USD value received on PulseChain. */
  minUsd: number
  /** Recipient must hold less than this (wei) at send time. */
  maxRecipientWei: bigint
  /** Drops per UTC day. */
  dailyCap: number
  /** Lifetime PLS budget (wei). */
  budgetWei: bigint
  /** Ethereum bridge tx must be younger than this. */
  maxAgeSeconds: number
  /** Claim/register requests per IP per hour. */
  ipLimitPerHour: number
  /** Offer switches off when the drop wallet holds less than this many drops. */
  minWalletDrops: number
}

export const GAS_DROP_DEFAULTS: GasDropConfig = {
  enabled: false,
  dropWei: parseEther('3000'),
  minUsd: 25,
  maxRecipientWei: parseEther('500'),
  dailyCap: 100,
  budgetWei: parseEther('3000000'),
  maxAgeSeconds: 7 * 24 * 3600,
  ipLimitPerHour: 10,
  minWalletDrops: 5
}

/** Reasons a drop is not (yet) sent. `final` reasons never change for that bridge. */
export const GAS_DROP_REASONS = {
  // final — this bridge will never get a drop
  'no-marker': { final: true, text: 'This bridge was not started on bagswap.me.' },
  'not-bridge': { final: true, text: 'No Ethereum → PulseChain bridge found in this transaction.' },
  'eth-failed': { final: true, text: 'The Ethereum transaction failed.' },
  'bridge-failed': { final: true, text: 'The bridge could not deliver this transfer on PulseChain.' },
  'too-small': { final: true, text: 'Bridged amount under the minimum for free gas.' },
  'too-old': { final: true, text: 'This bridge is too old for free gas.' },
  'has-pls': { final: true, text: 'This wallet already holds PLS, so no gas is needed.' },
  'contract-recipient': { final: true, text: 'Free gas only goes to regular wallets, not contracts.' },
  'recipient-claimed': { final: true, text: 'This PulseChain wallet already received free gas.' },
  'sender-claimed': { final: true, text: 'Free gas was already sent for a bridge from this Ethereum wallet.' },
  // temporary — retried later (by the page or the scheduled sweep)
  pending: { final: false, text: 'Waiting for the bridge to arrive on PulseChain.' },
  'daily-limit': { final: false, text: 'Today’s free gas is used up. It will be retried automatically while supply lasts.' },
  'sold-out': { final: false, text: 'Free gas has ended for now.' },
  paused: { final: false, text: 'Free gas is paused right now.' },
  'no-price': { final: false, text: 'Could not price this transfer right now. Retrying shortly.' },
  busy: { final: false, text: 'Busy sending another drop. Retrying shortly.' },
  unavailable: { final: false, text: 'Free gas is temporarily unavailable.' },
  'rate-limited': { final: false, text: 'Too many requests. Try again in a little while.' }
} as const

export type GasDropReason = keyof typeof GAS_DROP_REASONS

export function isFinalReason(reason: GasDropReason): boolean {
  return GAS_DROP_REASONS[reason].final
}

export type EligibilityInput = {
  config: GasDropConfig
  /** Whether the offer is switched on AND the server has a key + store. */
  operational: boolean
  hasMarker: boolean
  /** Seconds since the Ethereum block. */
  ageSeconds: number
  /** USD value received on PulseChain; null = no price available. */
  receivedUsd: number | null
  recipientBalanceWei: bigint
  recipientIsContract: boolean
  recipientClaimed: boolean
  senderClaimed: boolean
  dropsToday: number
  spentWei: bigint
  walletBalanceWei: bigint
  /** PLS needed for the transfer's own gas (wei). */
  gasReserveWei: bigint
}

export type Eligibility = { ok: true } | { ok: false; reason: GasDropReason }

/**
 * All rules in one place. Order matters: bridge-specific final reasons first (so a user sees
 * the real reason), then the recipient, then global supply.
 */
export function evaluateEligibility(input: EligibilityInput): Eligibility {
  const { config } = input
  if (!input.operational || !config.enabled) return { ok: false, reason: 'paused' }
  if (!input.hasMarker) return { ok: false, reason: 'no-marker' }
  if (input.ageSeconds > config.maxAgeSeconds) return { ok: false, reason: 'too-old' }
  if (input.receivedUsd == null) return { ok: false, reason: 'no-price' }
  if (input.receivedUsd < config.minUsd) return { ok: false, reason: 'too-small' }
  if (input.recipientIsContract) return { ok: false, reason: 'contract-recipient' }
  if (input.recipientClaimed) return { ok: false, reason: 'recipient-claimed' }
  if (input.senderClaimed) return { ok: false, reason: 'sender-claimed' }
  if (input.recipientBalanceWei >= config.maxRecipientWei) return { ok: false, reason: 'has-pls' }
  if (input.spentWei + config.dropWei > config.budgetWei) return { ok: false, reason: 'sold-out' }
  if (input.walletBalanceWei < config.dropWei * BigInt(config.minWalletDrops) + input.gasReserveWei) {
    return { ok: false, reason: 'sold-out' }
  }
  if (input.dropsToday >= config.dailyCap) return { ok: false, reason: 'daily-limit' }
  return { ok: true }
}

/** Offer visibility for the form (no bridge yet): same global checks, no bridge facts. */
export function offerState(args: {
  config: GasDropConfig
  operational: boolean
  dropsToday: number
  spentWei: bigint
  walletBalanceWei: bigint
  gasReserveWei: bigint
}): 'on' | 'paused' | 'sold-out' | 'daily-limit' {
  const { config } = args
  if (!args.operational || !config.enabled) return 'paused'
  if (args.spentWei + config.dropWei > config.budgetWei) return 'sold-out'
  if (args.walletBalanceWei < config.dropWei * BigInt(config.minWalletDrops) + args.gasReserveWei) return 'sold-out'
  if (args.dropsToday >= config.dailyCap) return 'daily-limit'
  return 'on'
}

// ------------------------------------------------------------------ amounts

/** Stablecoins count as $1. ETH / HEX need a price; no price → null (no drop). */
export const STABLE_ASSETS = new Set(['USDC', 'USDT', 'DAI'])

export function receivedUsd(assetKey: string, raw: bigint, decimals: number, priceUsd: number | null): number | null {
  const amount = Number(formatUnits(raw, decimals))
  if (!Number.isFinite(amount)) return null
  if (STABLE_ASSETS.has(assetKey)) return amount
  if (priceUsd == null || !Number.isFinite(priceUsd) || priceUsd <= 0) return null
  return amount * priceUsd
}

/** "3,000" for display. */
export function formatPls(wei: bigint): string {
  const whole = wei / 10n ** 18n
  return whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** UTC day key, e.g. "2026-09-27". */
export function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10)
}

// ------------------------------------------------------------------ API shapes

export type GasDropStatusResponse = {
  offer: 'on' | 'paused' | 'sold-out' | 'daily-limit'
  dropPls: string
  minUsd: number
  /** Present when ?recipient= was given. */
  recipient?: {
    state: 'eligible' | 'has-pls' | 'contract-recipient' | 'recipient-claimed' | 'unknown'
  }
}

export type GasDropClaimResponse =
  | { status: 'sent'; dropTxHash: Hex; amountPls: string }
  | { status: 'pending' | 'ineligible' | 'retry'; reason: GasDropReason; message: string }

/** Per-bridge gas drop state kept in the browser's bridge tracker (localStorage). */
export type GasDropEntryStatus = 'registered' | 'waiting' | 'sent' | 'ineligible'

export type GasDropEntry = {
  status: GasDropEntryStatus
  dropTxHash?: `0x${string}`
  amountPls?: string
  /** Server message for waiting / ineligible (plain text, never HTML). */
  message?: string
  /** Last claim attempt (ms). */
  checkedAt?: number
  attempts?: number
}

const MAX_CLAIM_ATTEMPTS = 40

export function mapClaimResponse(prev: GasDropEntry, res: GasDropClaimResponse, now: number): GasDropEntry {
  if (res.status === 'sent') return { status: 'sent', dropTxHash: res.dropTxHash, amountPls: res.amountPls, checkedAt: now }
  if (res.status === 'ineligible') return { status: 'ineligible', message: res.message, checkedAt: now }
  return { status: 'waiting', message: res.message, checkedAt: now, attempts: (prev.attempts ?? 0) + 1 }
}

/** 20 s, 40 s, 80 s … capped at 5 min between attempts; gives up after 40. */
export function nextAttemptDue(entry: GasDropEntry, now: number): boolean {
  if (entry.status !== 'registered' && entry.status !== 'waiting') return false
  const attempts = entry.attempts ?? 0
  if (attempts >= MAX_CLAIM_ATTEMPTS) return false
  if (!entry.checkedAt) return true
  const wait = Math.min(300_000, 20_000 * 2 ** Math.min(attempts, 4))
  return now - entry.checkedAt >= wait
}

export const GAS_DROP_API = {
  status: '/api/gas-drop/status',
  register: '/api/gas-drop/register',
  claim: '/api/gas-drop/claim'
} as const

/** Public copy. Never mentions fees. */
export const GAS_DROP_COPY = {
  offer: (pls: string, minUsd: number) =>
    `New to PulseChain? Bridge $${minUsd}+ and we’ll send ~${pls} PLS for gas so you can make your first swaps.`,
  rules: 'One per wallet, limited daily supply, may end anytime. Only for bridges started here.',
  sending: 'Sending free gas…',
  sent: (pls: string) => `${pls} PLS sent for gas`
} as const

// ------------------------------------------------------------------ bridge form

export type GasDropFormPlan = {
  /** Show the offer block under the amount. */
  show: boolean
  /** Attach the drop to the bridge when it is sent (register + claim on arrival). */
  register: boolean
  line: string
  tone: 'ok' | 'muted'
}

/**
 * What the bridge form shows for a status response and the USD value the user will receive.
 * Only a hint: the server re-checks everything after the bridge arrives.
 */
export function gasDropFormPlan(status: GasDropStatusResponse | null, receivedUsdValue: number | null): GasDropFormPlan {
  const hidden: GasDropFormPlan = { show: false, register: false, line: '', tone: 'muted' }
  if (!status) return hidden
  if (status.offer === 'paused' || status.offer === 'sold-out') return hidden
  if (status.offer === 'daily-limit') return { show: true, register: false, line: 'Free gas is used up for today.', tone: 'muted' }
  const state = status.recipient?.state
  if (state === 'has-pls') return { show: true, register: false, line: 'This wallet already holds PLS, so no gas is needed.', tone: 'muted' }
  if (state === 'recipient-claimed') return { show: true, register: false, line: 'This wallet already received free gas.', tone: 'muted' }
  if (state === 'contract-recipient') return { show: true, register: false, line: 'Free gas only goes to regular wallets, not contracts.', tone: 'muted' }
  if (receivedUsdValue != null && receivedUsdValue < status.minUsd) {
    return { show: true, register: false, line: `Bridge at least $${status.minUsd} to qualify.`, tone: 'muted' }
  }
  if (state === 'eligible' && receivedUsdValue != null) return { show: true, register: true, line: '✓ This wallet qualifies.', tone: 'ok' }
  return { show: true, register: true, line: `Bridge at least $${status.minUsd} to qualify.`, tone: 'muted' }
}
