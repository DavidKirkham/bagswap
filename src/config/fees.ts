import { getAddress, isAddress, zeroAddress } from 'viem'
import { YBAC, isNativeListed, type ListedToken } from './tokens'

/**
 * BagSwap interface fee. Production builds read VITE_FEE_RECIPIENT / VITE_FEE_BPS
 * from `.env.production`. There is no in-app control to change the recipient.
 *
 * Fail-closed: missing, zero, or non-checksummable addresses disable the fee
 * rather than sending value to a guessed address.
 *
 * Of each 30 bps skim: 50% treasury, 50% buy YBAC and burn to `YBAC_BURN_ADDRESS`.
 * Burns are on-chain transfers / router `to` — never UI-only.
 */
export const DEFAULT_FEE_BPS = 30
/** Hard cap so a mistaken env cannot take more than 1%. */
export const MAX_FEE_BPS = 100

/** Canonical EVM dead address (EIP-55). YBAC buy-and-burn `to` / direct burns. */
export const YBAC_BURN_ADDRESS = getAddress('0x000000000000000000000000000000000000dead')

export type FeeConfig = {
  recipient: `0x${string}` | null
  bps: number
  enabled: boolean
  warning: string | null
}

function parseBps(raw: string | undefined): number {
  if (raw == null || raw.trim() === '') return DEFAULT_FEE_BPS
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return DEFAULT_FEE_BPS
  return Math.min(MAX_FEE_BPS, Math.floor(n))
}

export function getFeeConfig(): FeeConfig {
  const raw = import.meta.env.VITE_FEE_RECIPIENT?.trim()
  const bps = parseBps(import.meta.env.VITE_FEE_BPS)
  if (!raw) {
    return {
      recipient: null,
      bps: 0,
      enabled: false,
      warning: 'BagSwap fee is off: VITE_FEE_RECIPIENT is not set for this build.'
    }
  }
  if (!isAddress(raw) || raw.toLowerCase() === zeroAddress) {
    return {
      recipient: null,
      bps: 0,
      enabled: false,
      warning: 'BagSwap fee is off: VITE_FEE_RECIPIENT is not a valid address.'
    }
  }
  let recipient: `0x${string}`
  try {
    recipient = getAddress(raw)
  } catch {
    return {
      recipient: null,
      bps: 0,
      enabled: false,
      warning: 'BagSwap fee is off: VITE_FEE_RECIPIENT failed EIP-55 checksum.'
    }
  }
  if (bps <= 0) {
    return { recipient, bps: 0, enabled: false, warning: 'BagSwap fee rate is 0 bps for this build.' }
  }
  return { recipient, bps, enabled: true, warning: null }
}

export function splitFee(amount: bigint, bps: number): { feeAmount: bigint; netAmount: bigint } {
  if (amount <= 1n || bps <= 0) return { feeAmount: 0n, netAmount: amount }
  const feeAmount = (amount * BigInt(bps)) / 10_000n
  if (feeAmount === 0n || feeAmount >= amount) return { feeAmount: 0n, netAmount: amount }
  return { feeAmount, netAmount: amount - feeAmount }
}

/** Odd wei goes to treasury so the burn half never exceeds 50%. */
export function splitFeeShares(feeAmount: bigint): { treasuryAmount: bigint; burnAmount: bigint } {
  if (feeAmount <= 1n) return { treasuryAmount: feeAmount, burnAmount: 0n }
  const burnAmount = feeAmount / 2n
  return { treasuryAmount: feeAmount - burnAmount, burnAmount }
}

export function isYbacToken(token: ListedToken): boolean {
  if (isNativeListed(token)) return false
  return token.address.toLowerCase() === YBAC.address.toLowerCase()
}

export function feePercentLabel(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`
}

export function feePolicyLabel(bps: number): string {
  return `BagSwap fee ${feePercentLabel(bps)} — 50% buy & burn YBAC, 50% treasury`
}

/** LI.FI atomic skim: entire 30 bps to treasury (no YBAC burn). */
export function feePolicyLabelTreasury(bps: number): string {
  return `BagSwap fee ${feePercentLabel(bps)} — 100% treasury`
}
