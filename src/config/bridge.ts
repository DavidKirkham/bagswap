/**
 * Official PulseChain bridge (OmniBridge / AMB), Ethereum (1) ⇄ PulseChain (369).
 * Ethereum → PulseChain is documented first; PulseChain → Ethereum (with the claim
 * step on Ethereum) is documented in the REVERSE DIRECTION block further down.
 *
 * BagSwap only builds the transaction; the user's wallet sends it straight to the
 * PulseChain bridge contracts. No BagSwap fee, router, skimmer or custody is involved.
 *
 * SOURCES (fetched 2026-09-25):
 *  - https://bridge.pulsechain.com/version.json → official release v1.1.7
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

// =====================================================================================
// REVERSE DIRECTION: PulseChain (369) → Ethereum (1)
// =====================================================================================
/*
 * SOURCES (fetched 2026-09-26 from the then-current v1.1.5 IPFS build (main.js);
 * the official release is now v1.1.7):
 *  - Token mode: homeMediator.nativeTokenAddress(token) ≠ 0 → "erc677" → the UI sends
 *    token.transferAndCall(homeMediator, amount, receiver) (no approval step).
 *  - "Receive native ETH" for WETH-from-Ethereum: transferAndCall data = helper[1] ++ receiver,
 *    i.e. the Ethereum-side recipient is the WETH router (0x8AC4…), which unwraps and forwards ETH.
 *  - Claim: read UserRequestForSignature(messageId, encodedData) from the PulseChain tx receipt,
 *    hash = keccak256(encodedData), require homeAmb.isAlreadyProcessed(homeAmb.numMessagesSigned(hash)),
 *    read homeAmb.signature(hash, i) for i < requiredSignatures, pack as
 *    [count:1][v…][r…][s…], then foreignAmb.safeExecuteSignaturesWithAutoGasLimit(encodedData, packed).
 *    "Already claimed" = foreignAmb.messageCallStatus / relayedMessages(messageId).
 *
 * ON-CHAIN VERIFICATION (2026-09-26, read-only; re-run with `npm run verify:bridge`):
 *  - Each asset's PulseChain token: bridgeContract() = HOME_MEDIATOR, isBridge(HOME_MEDIATOR) = true,
 *    homeMediator.nativeTokenAddress(pulse) = the Ethereum token (so it is a bridged ERC-677 that
 *    burns on PulseChain and unlocks the original on Ethereum).
 *  - Limits (home side, per PulseChain token): minPerTx = 0.018 whole tokens for every asset;
 *    maxPerTx / dailyLimit and foreignMediator.executionMaxPerTx / executionDailyLimit are huge
 *    (5e11 / 1e12 whole tokens). Read live in the UI.
 *  - Fee manager HOME_TO_FOREIGN_FEE() = keccak256("homeToForeignFee") = 0x741ede13…; calculateFee = 0.3%
 *    for all five assets at verification time (read live before every transfer; deducted on PulseChain).
 *  - Both AMBs: requiredSignatures() = 5 of the same 8 validators; requiredBlockConfirmations() = 65.
 *  - foreignMediator.mediatorBalance(ethToken) ≥ PulseChain totalSupply for every asset (backed).
 *  - AMB implementations contain safeExecuteSignaturesWithAutoGasLimit / executeSignatures /
 *    relayedMessages / messageCallStatus (Ethereum) and numMessagesSigned / signature / message /
 *    isAlreadyProcessed (PulseChain). WETH router contains onTokenBridged(address,uint256,bytes).
 *  - Real round trips (PulseChain tx → Ethereum claim, our packed signatures byte-identical to the claim input):
 *      USDC 0x8d813dc3…a17c → 0x53b067d8…e0d2   · eHEX 0x51221cab…5677 → 0x9ade3eb0…1ebb
 *      DAI  0x99bd7559…ed78 → 0x7fb263ed…1394   · USDT 0x2d931fc2…73be → 0x352e8944…f678
 *      WETH→ETH 0x6f5ae28c…4d11 → 0x39bc5711…1d1d (router unwrapped WETH and forwarded ETH)
 *      relayTokens path 0x1e15b1c4…d933 → executeSignatures 0xaf1c175c…8527
 *    and eth_estimateGas of the claim for a signed-but-unclaimed USDT message succeeded (~322k gas)
 *    while a tampered signature reverted.
 *  - Signatures collected 11–17 min after the PulseChain tx (65 PulseChain confirmations + signing).
 *  - Excluded: native PLS / WPLS and other PulseChain-native tokens use a separate mediator pair
 *    (0x0e18…3996 ⇄ 0xe20E…68bF) and arrive as bridged tokens on Ethereum — not a round trip of
 *    the assets above. PulseChain "fork copies" (pHEX at 0x2b59…, pDAI at 0x6B17…, etc.) are
 *    PulseChain-native and would arrive as new bridged tokens on Ethereum, so they are never offered.
 */

export type BridgeDirection = 'eth-to-pls' | 'pls-to-eth'

/** keccak256("homeToForeignFee"); equals feeManager.HOME_TO_FOREIGN_FEE() on-chain. */
export const HOME_TO_FOREIGN_FEE =
  '0x741ede137d0537e88e0ea0ff25b1f22d837903dbbee8980b4a06e8523247ee26' as const

/** PulseChain AMB requiredBlockConfirmations() at verification time; read live for the tracker. */
export const HOME_REQUIRED_CONFIRMATIONS_FALLBACK = 65
/** Validator signatures needed at verification time; read live from the PulseChain AMB. */
export const REQUIRED_SIGNATURES_FALLBACK = 5

/** Observed 11–17 min until signatures are collected; shown as a range, never a promise. */
export const REVERSE_SIGNATURE_ETA_MINUTES = { low: 12, high: 25 } as const

/** Observed claim gas: 243k–261k used; eth_estimateGas ~322k. Used only for the displayed estimate. */
export const CLAIM_GAS_ESTIMATE = 330_000n

/** PulseChain gas for transferAndCall on the bridged token (observed ~180–220k); padded. */
export const REVERSE_SEND_GAS_ESTIMATE = 300_000n

/** ERC-677 transferAndCall on the PulseChain bridged token (burns it through the home mediator). */
export const ERC677_ABI = [
  {
    type: 'function',
    name: 'transferAndCall',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'data', type: 'bytes' }
    ],
    outputs: [{ type: 'bool' }]
  }
] as const

/** Emitted by the PulseChain AMB for every PulseChain → Ethereum message; carries the data to claim with. */
export const USER_REQUEST_FOR_SIGNATURE_EVENT = {
  type: 'event',
  name: 'UserRequestForSignature',
  inputs: [
    { name: 'messageId', type: 'bytes32', indexed: true },
    { name: 'encodedData', type: 'bytes', indexed: false }
  ]
} as const

/** Emitted by the Ethereum AMB when a message is executed (claimed). */
export const RELAYED_MESSAGE_EVENT = {
  type: 'event',
  name: 'RelayedMessage',
  inputs: [
    { name: 'sender', type: 'address', indexed: true },
    { name: 'executor', type: 'address', indexed: true },
    { name: 'messageId', type: 'bytes32', indexed: true },
    { name: 'status', type: 'bool', indexed: false }
  ]
} as const

/** Home mediator FeeDistributed(fee, token, messageId): the bridge fee taken on PulseChain. */
export const FEE_DISTRIBUTED_EVENT = {
  type: 'event',
  name: 'FeeDistributed',
  inputs: [
    { name: 'fee', type: 'uint256', indexed: false },
    { name: 'token', type: 'address', indexed: true },
    { name: 'messageId', type: 'bytes32', indexed: true }
  ]
} as const

export const HOME_AMB_ABI = [
  { type: 'function', name: 'requiredSignatures', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'requiredBlockConfirmations', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'numMessagesSigned', stateMutability: 'view', inputs: [{ name: '_message', type: 'bytes32' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'isAlreadyProcessed', stateMutability: 'pure', inputs: [{ name: '_number', type: 'uint256' }], outputs: [{ type: 'bool' }] },
  {
    type: 'function',
    name: 'signature',
    stateMutability: 'view',
    inputs: [
      { name: '_hash', type: 'bytes32' },
      { name: '_index', type: 'uint256' }
    ],
    outputs: [{ type: 'bytes' }]
  },
  { type: 'function', name: 'message', stateMutability: 'view', inputs: [{ name: '_hash', type: 'bytes32' }], outputs: [{ type: 'bytes' }] },
  USER_REQUEST_FOR_SIGNATURE_EVENT
] as const

export const FOREIGN_AMB_ABI = [
  {
    type: 'function',
    name: 'safeExecuteSignaturesWithAutoGasLimit',
    stateMutability: 'nonpayable',
    inputs: [
      { name: '_data', type: 'bytes' },
      { name: '_signatures', type: 'bytes' }
    ],
    outputs: []
  },
  { type: 'function', name: 'relayedMessages', stateMutability: 'view', inputs: [{ name: '_txHash', type: 'bytes32' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'messageCallStatus', stateMutability: 'view', inputs: [{ name: '_messageId', type: 'bytes32' }], outputs: [{ type: 'bool' }] },
  RELAYED_MESSAGE_EVENT
] as const

/** Limits for the reverse direction: source = home mediator, destination = foreign mediator. */
export const REVERSE_LIMITS_ABI = [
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
  }
] as const
