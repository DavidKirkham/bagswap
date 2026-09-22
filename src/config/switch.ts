/**
 * Switch Limit Orders on PulseChain (chain 369).
 *
 * Live deployments are loaded at runtime from GET /limit-orders/config.
 * These constants are fallbacks verified 2026-09-22 against that endpoint
 * and public RPC bytecode (contracts have code).
 *
 * Protocol: EIP-712 signed ERC-20 orders (gasless to create) + on-chain
 * SwitchPLSFlow for native PLS. Switch operators fill against PulseChain
 * liquidity (including PulseX V2). Cancel is on-chain invalidateNonce /
 * PLSFlow.cancelOrder.
 *
 * Docs: https://github.com/BuildTheTech/Switch-SDK/blob/master/LIMIT-ORDERS.md
 * API:  https://quote.switch.win
 */
export const SWITCH_API_UPSTREAM = 'https://quote.switch.win'
export const SWITCH_API_NETWORK = 'pulsechain' as const
export const NATIVE_PLS_SENTINEL = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' as const
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const

/** Fallbacks if /limit-orders/config is unreachable. Prefer live config. */
export const SWITCH_LIMIT_ORDER_V3 = '0x2afBf0aB8d958a0227742F7a8BdA00c96372E4D7' as const
export const SWITCH_ROUTER_CURRENT = '0x2dFc8B6e13fF7F04e37Ef97006084805D65a6F19' as const
export const SWITCH_PLS_FLOW_V3 = '0x0362177FF2ad25a33a879c881a5055575C63a4cE' as const

export const LIMIT_ORDER_EIP712_TYPES = {
  LimitOrder: [
    { name: 'maker', type: 'address' },
    { name: 'tokenIn', type: 'address' },
    { name: 'tokenOut', type: 'address' },
    { name: 'amountIn', type: 'uint256' },
    { name: 'minAmountOut', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
    { name: 'nonce', type: 'uint256' },
    { name: 'feeOnOutput', type: 'bool' },
    { name: 'recipient', type: 'address' },
    { name: 'unwrapOutput', type: 'bool' },
    { name: 'partnerAddress', type: 'address' }
  ]
} as const

export const LIMIT_ORDER_ABI = [
  {
    type: 'function',
    name: 'invalidateNonce',
    stateMutability: 'nonpayable',
    inputs: [{ name: '_nonce', type: 'uint256' }],
    outputs: []
  },
  {
    type: 'function',
    name: 'invalidateNonces',
    stateMutability: 'nonpayable',
    inputs: [{ name: '_nonces', type: 'uint256[]' }],
    outputs: []
  },
  {
    type: 'function',
    name: 'isNonceUsed',
    stateMutability: 'view',
    inputs: [
      { name: 'maker', type: 'address' },
      { name: 'nonce', type: 'uint256' }
    ],
    outputs: [{ type: 'bool' }]
  },
  {
    type: 'function',
    name: 'canFillOrder',
    stateMutability: 'view',
    inputs: [
      {
        name: 'order',
        type: 'tuple',
        components: [
          { name: 'maker', type: 'address' },
          { name: 'tokenIn', type: 'address' },
          { name: 'tokenOut', type: 'address' },
          { name: 'amountIn', type: 'uint256' },
          { name: 'minAmountOut', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
          { name: 'nonce', type: 'uint256' },
          { name: 'feeOnOutput', type: 'bool' },
          { name: 'recipient', type: 'address' },
          { name: 'unwrapOutput', type: 'bool' },
          { name: 'partnerAddress', type: 'address' }
        ]
      },
      { name: 'signature', type: 'bytes' }
    ],
    outputs: [{ type: 'bool' }]
  }
] as const

export const PLS_FLOW_ABI = [
  {
    type: 'function',
    name: 'createOrder',
    stateMutability: 'payable',
    inputs: [
      { name: 'tokenOut', type: 'address' },
      { name: 'minAmountOut', type: 'uint256' },
      { name: 'deadline', type: 'uint256' },
      { name: 'feeOnOutput', type: 'bool' },
      { name: 'unwrapOutput', type: 'bool' },
      { name: 'partnerAddress', type: 'address' },
      { name: 'recipient', type: 'address' }
    ],
    outputs: [{ name: 'nonce', type: 'uint256' }]
  },
  {
    type: 'function',
    name: 'cancelOrder',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'nonce', type: 'uint256' }],
    outputs: []
  },
  {
    type: 'event',
    name: 'PLSOrderCreated',
    inputs: [
      { name: 'originalMaker', type: 'address', indexed: true },
      { name: 'nonce', type: 'uint256', indexed: true },
      { name: 'tokenOut', type: 'address', indexed: false },
      { name: 'amountIn', type: 'uint256', indexed: false },
      { name: 'minAmountOut', type: 'uint256', indexed: false },
      { name: 'deadline', type: 'uint256', indexed: false },
      { name: 'recipient', type: 'address', indexed: false }
    ]
  }
] as const
