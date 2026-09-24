import { getAddress, isAddress, zeroAddress } from 'viem'
import { PULSECHAIN_ID } from './chain'

/**
 * Deployed BagSwapFeeSkimmer per LI.FI chain. Empty / missing = fee waived on that chain
 * (same fail-closed spirit as VITE_FEE_ROUTER on Pulse).
 *
 * Preferred env: VITE_FEE_SKIMMERS JSON map, e.g.
 *   {"1":"0x…","56":"0x…","137":"0x…","8453":"0x…","42161":"0x…","43114":"0x…"}
 *
 * Optional per-chain override: VITE_FEE_SKIMMER_<CHAINID> (takes precedence if set).
 * PulseChain (369) must NOT use this path — it stays on BagSwapFeeRouter.
 */
export const LIFI_DIAMOND = getAddress('0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE')

/** Chains we ship a Remix constructor kit for (treasury-only skim). */
export const FEE_SKIMMER_CHAIN_IDS = [1, 56, 137, 8453, 42161, 43114] as const

function parseAddress(raw: string | undefined): `0x${string}` | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || !isAddress(trimmed, { strict: false })) return null
  try {
    const address = getAddress(trimmed)
    return address === zeroAddress ? null : address
  } catch {
    return null
  }
}

function parseSkimmerMap(): Record<number, `0x${string}`> {
  const out: Record<number, `0x${string}`> = {}
  const json = import.meta.env.VITE_FEE_SKIMMERS?.trim()
  if (json) {
    try {
      const parsed = JSON.parse(json) as Record<string, string>
      for (const [key, value] of Object.entries(parsed)) {
        const chainId = Number(key)
        if (!Number.isFinite(chainId) || chainId === PULSECHAIN_ID) continue
        const address = parseAddress(value)
        if (address) out[chainId] = address
      }
    } catch {
      // Invalid JSON → ignore map; per-chain vars may still apply.
    }
  }
  for (const chainId of FEE_SKIMMER_CHAIN_IDS) {
    const raw = (import.meta.env as Record<string, string | undefined>)[`VITE_FEE_SKIMMER_${chainId}`]
    const address = parseAddress(raw)
    if (address) out[chainId] = address
  }
  return out
}

let cached: Record<number, `0x${string}`> | null = null

function skimmerMap(): Record<number, `0x${string}`> {
  if (!cached) cached = parseSkimmerMap()
  return cached
}

export function getFeeSkimmerAddress(chainId: number): `0x${string}` | null {
  if (chainId === PULSECHAIN_ID) return null
  return skimmerMap()[chainId] ?? null
}

export function lifiAtomicFeeEnabled(chainId: number): boolean {
  return getFeeSkimmerAddress(chainId) !== null
}

export const FEE_SKIMMER_ABI = [
  {
    type: 'function',
    name: 'executeTokens',
    stateMutability: 'payable',
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'amountIn', type: 'uint256' },
      { name: 'approvalAddress', type: 'address' },
      { name: 'target', type: 'address' },
      { name: 'data', type: 'bytes' },
      { name: 'callValue', type: 'uint256' }
    ],
    outputs: []
  },
  {
    type: 'function',
    name: 'executeNative',
    stateMutability: 'payable',
    inputs: [
      { name: 'amountIn', type: 'uint256' },
      { name: 'target', type: 'address' },
      { name: 'data', type: 'bytes' }
    ],
    outputs: []
  },
  {
    type: 'function',
    name: 'previewFee',
    stateMutability: 'view',
    inputs: [{ name: 'amount', type: 'uint256' }],
    outputs: [
      { name: 'feeAmount', type: 'uint256' },
      { name: 'netAmount', type: 'uint256' }
    ]
  },
  {
    type: 'function',
    name: 'feeBps',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint16' }]
  },
  {
    type: 'function',
    name: 'treasury',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }]
  },
  {
    type: 'function',
    name: 'wrappedNative',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }]
  },
  {
    type: 'function',
    name: 'paused',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'bool' }]
  },
  {
    type: 'function',
    name: 'allowedTarget',
    stateMutability: 'view',
    inputs: [{ name: '', type: 'address' }],
    outputs: [{ name: '', type: 'bool' }]
  },
  {
    type: 'event',
    name: 'FeeSettled',
    inputs: [
      { name: 'payer', type: 'address', indexed: true },
      { name: 'tokenIn', type: 'address', indexed: true },
      { name: 'feeAmount', type: 'uint256', indexed: false },
      { name: 'treasuryAmount', type: 'uint256', indexed: false },
      { name: 'burned', type: 'bool', indexed: false }
    ]
  },
  {
    type: 'event',
    name: 'SwapExecuted',
    inputs: [
      { name: 'payer', type: 'address', indexed: true },
      { name: 'target', type: 'address', indexed: true },
      { name: 'tokenIn', type: 'address', indexed: true },
      { name: 'amountIn', type: 'uint256', indexed: false },
      { name: 'netIn', type: 'uint256', indexed: false },
      { name: 'success', type: 'bool', indexed: false }
    ]
  }
] as const
