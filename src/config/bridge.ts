/**
 * Official PulseChain bridge (OmniBridge / AMB), Ethereum (1) → PulseChain (369).
 *
 * BagSwap only builds the transaction; the user's wallet sends it straight to the
 * PulseChain bridge contracts. No BagSwap fee, router, skimmer or custody is involved.
 *
 * SOURCES (fetched 2026-09-25):
 *  - https://bridge.pulsechain.com/version.json → official release v1.1.5
 *    (gitlab.com/pulsechaincom/pulsechain-bridge-server), IPFS build
 *    bafybeidiqi4vctdd4b4w25aknradtdioh63phuqmobyu5fp6kutfjih36q.
 *  - That build's static/js/main.3cb38ca5.js "mainnet⥊pulse" config:
 *    foreignMediatorAddress, homeMediatorAddress, foreignAmbAddress, homeAmbAddress,
 *    helper (WETH router) address for chain 1, homeWrappedForeignCurrencyAddress (WETH on 369).
 *    The same bundle builds txs as: native ETH → helper.wrapAndRelayTokens(receiver) payable;
 *    Ethereum-native ERC-20 → approve(foreignMediator) then foreignMediator.relayTokens(token, receiver, amount).
 *  - Its pulsebridge.tokenlist.json lists WETH, USDC, USDT, DAI and HEX on chain 1.
 *
 * ON-CHAIN VERIFICATION (eth_call, 2026-09-25, ethereum.publicnode.com + rpc.pulsechain.com;
 * re-run with `npm run verify:bridge`):
 *  - Both mediators: code present, getBridgeMode() = 0xb1516c26 (= keccak("multi-erc-to-erc-amb")),
 *    getBridgeInterfacesVersion() = 3.3.0.
 *  - foreignMediator.bridgeContract() = FOREIGN_AMB; foreignMediator.mediatorContractOnOtherSide() = HOME_MEDIATOR.
 *  - homeMediator.bridgeContract() = HOME_AMB; homeMediator.mediatorContractOnOtherSide() = FOREIGN_MEDIATOR.
 *  - Both AMBs: getBridgeMode() = 0x2544fbb9 (= keccak("arbitrary-message-bridge-core")), version 6.2.0,
 *    requiredSignatures() = 5, requiredBlockConfirmations() = 65.
 *  - WETH router: WETH() = Ethereum WETH, bridge() = FOREIGN_MEDIATOR; bytecode contains
 *    wrapAndRelayTokens(address); eth_call of wrapAndRelayTokens with 0.05 ETH succeeds and with
 *    0.01 ETH (below minPerTx) reverts.
 *  - Mediator implementation bytecode contains relayTokens(address,address,uint256) and the
 *    TokensBridgingInitiated / TokensBridged events used for tracking.
 *  - Each asset below: foreignMediator.isRegisteredAsNativeToken(token) = true,
 *    nativeTokenAddress(token) = 0x0 (Ethereum-native), homeMediator.bridgedTokenAddress(token) =
 *    the PulseChain address listed, and homeMediator.nativeTokenAddress(pulse) maps back.
 *  - Fee manager (homeMediator.feeManager()) calculateFee(FOREIGN_TO_HOME_FEE, token, amount) = 0 for
 *    every asset at verification time. The UI still reads the fee live before every bridge.
 *  - Real bridges observed: Ethereum TokensBridgingInitiated(messageId) → PulseChain
 *    TokensBridged(messageId) + HOME_AMB.messageCallStatus(messageId) = true, 13–19 min later.
 */

export const BRIDGE_SOURCE_CHAIN_ID = 1 as const
export const BRIDGE_DEST_CHAIN_ID = 369 as const

export const PULSECHAIN_BRIDGE = {
  /** ForeignOmnibridge proxy on Ethereum — spender for ERC-20 approvals, target of relayTokens. */
  foreignMediator: '0x1715a3E4A142d8b698131108995174F37aEBA10D',
  /** HomeOmnibridge proxy on PulseChain — mints bridged tokens, holds limits + feeManager. */
  homeMediator: '0x4fD0aaa7506f3d9cB8274bdB946Ec42A1b8751Ef',
  /** Arbitrary Message Bridge on Ethereum. */
  foreignAmb: '0xd0764FAe29E0a6a96fF685f71CfC685456D5636c',
  /** Arbitrary Message Bridge on PulseChain — messageCallStatus(messageId) flips true on arrival. */
  homeAmb: '0x6ef79FD6f9f840264332884240539Ed7A2dA8b2b',
  /** WETHOmnibridgeRouter on Ethereum — wraps ETH to WETH and relays it in one payable call. */
  wethRouter: '0x8AC4ae65b3656e26dC4e0e69108B392283350f55',
  /** Fee manager returned by homeMediator.feeManager() at verification time (read live in the UI). */
  feeManagerAtVerification: '0xBa86ca0AECA30247F9E2fd8736879997bCD01dc4'
} as const

/** keccak256("foreignToHomeFee"); equals feeManager.FOREIGN_TO_HOME_FEE() on-chain. */
export const FOREIGN_TO_HOME_FEE =
  '0x03be2b2875cb41e0e77355e802a16769bb8dfcf825061cde185c73bf94f12625' as const

/** Ethereum AMB requiredBlockConfirmations() at verification time; read live for the tracker. */
export const FOREIGN_REQUIRED_CONFIRMATIONS_FALLBACK = 65

/** Observed 13–19 min end to end; shown as an honest range, never a promise. */
export const BRIDGE_ETA_MINUTES = { typical: 20, low: 15, high: 30 } as const

/** Official launcher (links to the official IPFS build that shows bridge history). */
export const OFFICIAL_BRIDGE_URL = 'https://bridge.pulsechain.com'

export type BridgeAssetKey = 'ETH' | 'USDC' | 'USDT' | 'DAI' | 'HEX'

export type BridgeAsset = {
  key: BridgeAssetKey
  symbol: string
  name: string
  decimals: number
  /** Ethereum token address; null for native ETH. */
  ethAddress: `0x${string}` | null
  /** Token the mediator actually tracks on Ethereum (WETH for native ETH). */
  ethBridgeToken: `0x${string}`
  /** Bridged token on PulseChain (homeMediator.bridgedTokenAddress). */
  pulseAddress: `0x${string}`
  pulseSymbol: string
  pulseName: string
  /** USDT-style tokens that revert on approve(non-zero) when allowance is already non-zero. */
  approveResetRequired?: boolean
  logoURI?: string
}

const TW = (address: string) =>
  `https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/${address}/logo.png`

export const ETH_WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as const

export const BRIDGE_ASSETS: readonly BridgeAsset[] = [
  {
    key: 'ETH',
    symbol: 'ETH',
    name: 'Ether',
    decimals: 18,
    ethAddress: null,
    ethBridgeToken: ETH_WETH,
    pulseAddress: '0x02DcdD04e3F455D838cd1249292C58f3B79e3C3C',
    pulseSymbol: 'WETH',
    pulseName: 'Wrapped Ether from Ethereum',
    logoURI: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/info/logo.png'
  },
  {
    key: 'USDC',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
    ethAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    ethBridgeToken: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    pulseAddress: '0x15D38573d2feeb82e7ad5187aB8c1D52810B1f07',
    pulseSymbol: 'USDC',
    pulseName: 'USD Coin from Ethereum',
    logoURI: TW('0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48')
  },
  {
    key: 'USDT',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 6,
    ethAddress: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    ethBridgeToken: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    pulseAddress: '0x0Cb6F5a34ad42ec934882A05265A7d5F59b51A2f',
    pulseSymbol: 'USDT',
    pulseName: 'Tether USD from Ethereum',
    approveResetRequired: true,
    logoURI: TW('0xdAC17F958D2ee523a2206206994597C13D831ec7')
  },
  {
    key: 'DAI',
    symbol: 'DAI',
    name: 'Dai Stablecoin',
    decimals: 18,
    ethAddress: '0x6B175474E89094C44Da98b954EedeAC495271d0F',
    ethBridgeToken: '0x6B175474E89094C44Da98b954EedeAC495271d0F',
    pulseAddress: '0xefD766cCb38EaF1dfd701853BFCe31359239F305',
    pulseSymbol: 'DAI',
    pulseName: 'Dai Stablecoin from Ethereum',
    logoURI: TW('0x6B175474E89094C44Da98b954EedeAC495271d0F')
  },
  {
    key: 'HEX',
    symbol: 'HEX',
    name: 'HEX',
    decimals: 8,
    ethAddress: '0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39',
    ethBridgeToken: '0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39',
    pulseAddress: '0x57fde0a71132198BBeC939B98976993d8D89D225',
    pulseSymbol: 'eHEX',
    pulseName: 'HEX from Ethereum',
    logoURI: TW('0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39')
  }
]

export function bridgeAsset(key: string | null | undefined): BridgeAsset | undefined {
  if (!key) return undefined
  const upper = key.toUpperCase()
  return BRIDGE_ASSETS.find((asset) => asset.key === upper)
}

// ---- Minimal ABIs (only functions/events verified on-chain above) ----

/** Emitted by the Ethereum mediator; messageId links the two sides. */
export const TOKENS_BRIDGING_INITIATED_EVENT = {
  type: 'event',
  name: 'TokensBridgingInitiated',
  inputs: [
    { name: 'token', type: 'address', indexed: true },
    { name: 'sender', type: 'address', indexed: true },
    { name: 'value', type: 'uint256', indexed: false },
    { name: 'messageId', type: 'bytes32', indexed: true }
  ]
} as const

/** Emitted by the PulseChain mediator when the bridged tokens are minted to the recipient. */
export const TOKENS_BRIDGED_EVENT = {
  type: 'event',
  name: 'TokensBridged',
  inputs: [
    { name: 'token', type: 'address', indexed: true },
    { name: 'recipient', type: 'address', indexed: true },
    { name: 'value', type: 'uint256', indexed: false },
    { name: 'messageId', type: 'bytes32', indexed: true }
  ]
} as const

export const FOREIGN_MEDIATOR_ABI = [
  {
    type: 'function',
    name: 'relayTokens',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'token', type: 'address' },
      { name: '_receiver', type: 'address' },
      { name: '_value', type: 'uint256' }
    ],
    outputs: []
  },
  { type: 'function', name: 'getCurrentDay', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'minPerTx', stateMutability: 'view', inputs: [{ name: 'token', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'maxPerTx', stateMutability: 'view', inputs: [{ name: 'token', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'dailyLimit', stateMutability: 'view', inputs: [{ name: 'token', type: 'address' }], outputs: [{ type: 'uint256' }] },
  {
    type: 'function',
    name: 'totalSpentPerDay',
    stateMutability: 'view',
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'day', type: 'uint256' }
    ],
    outputs: [{ type: 'uint256' }]
  },
  TOKENS_BRIDGING_INITIATED_EVENT
] as const

export const HOME_MEDIATOR_ABI = [
  { type: 'function', name: 'getCurrentDay', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'feeManager', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'executionMaxPerTx', stateMutability: 'view', inputs: [{ name: 'token', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'executionDailyLimit', stateMutability: 'view', inputs: [{ name: 'token', type: 'address' }], outputs: [{ type: 'uint256' }] },
  {
    type: 'function',
    name: 'totalExecutedPerDay',
    stateMutability: 'view',
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'day', type: 'uint256' }
    ],
    outputs: [{ type: 'uint256' }]
  },
  TOKENS_BRIDGED_EVENT
] as const

export const WETH_ROUTER_ABI = [
  {
    type: 'function',
    name: 'wrapAndRelayTokens',
    stateMutability: 'payable',
    inputs: [{ name: '_receiver', type: 'address' }],
    outputs: []
  }
] as const

export const FEE_MANAGER_ABI = [
  {
    type: 'function',
    name: 'calculateFee',
    stateMutability: 'view',
    inputs: [
      { name: '_feeType', type: 'bytes32' },
      { name: '_token', type: 'address' },
      { name: '_value', type: 'uint256' }
    ],
    outputs: [{ type: 'uint256' }]
  }
] as const

export const AMB_ABI = [
  { type: 'function', name: 'messageCallStatus', stateMutability: 'view', inputs: [{ name: '_messageId', type: 'bytes32' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'failedMessageSender', stateMutability: 'view', inputs: [{ name: '_messageId', type: 'bytes32' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'requiredBlockConfirmations', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] }
] as const

/**
 * approve/allowance without a declared bool return: Ethereum USDT's approve() returns nothing,
 * so an ABI declaring `returns (bool)` makes simulation fail to decode. Works for every token.
 */
export const BRIDGE_ERC20_ABI = [
  {
    type: 'function',
    name: 'approve',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' }
    ],
    outputs: []
  },
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' }
    ],
    outputs: [{ type: 'uint256' }]
  }
] as const
