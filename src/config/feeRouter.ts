import { getAddress, isAddress, zeroAddress } from 'viem'
import { PULSECHAIN_ID } from './chain'

/**
 * Deployed BagSwapFeeRouter. Empty until the contract is on PulseChain.
 * When set, exact-input PulseChain swaps take the 30 bps fee inside the swap.
 */
export function getFeeRouterAddress(): `0x${string}` | null {
  const raw = import.meta.env.VITE_FEE_ROUTER?.trim()
  if (!raw || !isAddress(raw, { strict: false })) return null
  try {
    const address = getAddress(raw)
    return address === zeroAddress ? null : address
  } catch {
    return null
  }
}

export function pulseAtomicFeeEnabled(chainId: number): boolean {
  return chainId === PULSECHAIN_ID && getFeeRouterAddress() !== null
}

const ORDER_COMPONENTS = [
  { name: 'router', type: 'address' },
  { name: 'amountIn', type: 'uint256' },
  { name: 'amountOutMin', type: 'uint256' },
  { name: 'path', type: 'address[]' },
  { name: 'to', type: 'address' },
  { name: 'deadline', type: 'uint256' },
  { name: 'burnRouter', type: 'address' },
  { name: 'burnPath', type: 'address[]' },
  { name: 'burnAmountOutMin', type: 'uint256' }
] as const

export const FEE_ROUTER_ABI = [
  {
    type: 'function',
    name: 'swapExactTokensForTokens',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'order', type: 'tuple', components: ORDER_COMPONENTS }],
    outputs: [{ name: 'amountOut', type: 'uint256' }]
  },
  {
    type: 'function',
    name: 'swapExactETHForTokens',
    stateMutability: 'payable',
    inputs: [{ name: 'order', type: 'tuple', components: ORDER_COMPONENTS }],
    outputs: [{ name: 'amountOut', type: 'uint256' }]
  },
  {
    type: 'function',
    name: 'swapExactTokensForETH',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'order', type: 'tuple', components: ORDER_COMPONENTS }],
    outputs: [{ name: 'amountOut', type: 'uint256' }]
  },
  {
    type: 'function',
    name: 'previewFee',
    stateMutability: 'view',
    inputs: [{ name: 'amount', type: 'uint256' }],
    outputs: [
      { name: 'feeAmount', type: 'uint256' },
      { name: 'netAmount', type: 'uint256' },
      { name: 'treasuryAmount', type: 'uint256' },
      { name: 'burnAmount', type: 'uint256' }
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
    name: 'ybac',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }]
  },
  {
    type: 'function',
    name: 'burnAddress',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }]
  },
  {
    type: 'function',
    name: 'wpls',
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
    name: 'allowedRouter',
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
      { name: 'burnAmount', type: 'uint256', indexed: false },
      { name: 'ybacOut', type: 'uint256', indexed: false },
      { name: 'burned', type: 'bool', indexed: false }
    ]
  },
  {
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
  }
] as const
