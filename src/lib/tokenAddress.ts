/**
 * Contract address helpers for token rows (Explore copy / explorer link).
 *
 * Native coins (PLS, ETH, …) have no contract, so they get no address —
 * we do not substitute the wrapped token here.
 */
import { getAddress, isAddress } from 'viem'

const NO_CONTRACT = new Set([
  '0x0000000000000000000000000000000000000000',
  '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
])

/** Checksummed contract address, or null for native coins / non-address placeholders. */
export function copyableTokenAddress(token: { address: string; isNative?: boolean }): `0x${string}` | null {
  if (token.isNative) return null
  const raw = token.address?.trim()
  if (!raw || !isAddress(raw, { strict: false })) return null
  if (NO_CONTRACT.has(raw.toLowerCase())) return null
  try {
    return getAddress(raw.toLowerCase())
  } catch {
    return null
  }
}

/** 0x7870…e2C4 */
export function shortAddress(address: string): string {
  if (address.length <= 12) return address
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}
