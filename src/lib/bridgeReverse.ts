/**
 * Pure helpers for PulseChain → Ethereum on the official PulseChain bridge:
 * send-tx building, AMB message parsing, signature packing, claim-tx building
 * and the transfer state machine. No React / wagmi imports so
 * scripts/check-bridge.ts can run them under plain Node.
 *
 * Every encoding here was checked byte-for-byte against real mainnet transfers
 * (see the REVERSE DIRECTION block in src/config/bridge.ts).
 */
import { concat, decodeAbiParameters, decodeEventLog, getAddress, keccak256, size, slice, zeroAddress } from 'viem'
import {
  BRIDGE_ASSETS,
  ERC677_ABI,
  ETH_WETH,
  FEE_DISTRIBUTED_EVENT,
  FOREIGN_AMB_ABI,
  PULSECHAIN_BRIDGE,
  TOKENS_BRIDGING_INITIATED_EVENT,
  USER_REQUEST_FOR_SIGNATURE_EVENT,
  type BridgeAsset
} from '../config/bridge.ts'
import { formatTokenAmount, type AmountCheck, type BridgeLimits, type Hex, type ReceiptLog } from './bridge.ts'
import { parseTypedAmount } from './parseAmount.ts'

// ------------------------------------------------------------------ send tx

export type ReverseSendCall = {
  address: Hex
  abi: typeof ERC677_ABI
  functionName: 'transferAndCall'
  args: readonly [Hex, bigint, Hex]
}

/**
 * Exactly what the official bridge UI sends for bridged ("from Ethereum") tokens on PulseChain:
 *   pulseToken.transferAndCall(homeMediator, amount, data)
 * data = receiver (20 bytes), or — for WETH-from-Ethereum when the user wants native ETH —
 * wethRouter ++ receiver, so the Ethereum WETH router receives the WETH, unwraps it and
 * forwards ETH to the receiver. No approval is needed (ERC-677).
 */
export function buildReverseSendCall(
  asset: BridgeAsset,
  amount: bigint,
  recipient: Hex,
  opts: { unwrapEth?: boolean } = {}
): ReverseSendCall {
  if (amount <= 0n) throw new Error('Amount must be positive')
  const receiver = getAddress(recipient)
  if (receiver === zeroAddress) throw new Error('Recipient required')
  const unwrap = Boolean(opts.unwrapEth) && asset.key === 'ETH'
  const data = unwrap ? concat([getAddress(PULSECHAIN_BRIDGE.wethRouter), receiver]) : receiver
  return {
    address: getAddress(asset.pulseAddress),
    abi: ERC677_ABI,
    functionName: 'transferAndCall',
    args: [getAddress(PULSECHAIN_BRIDGE.homeMediator), amount, data.toLowerCase() as Hex]
  }
}

// ----------------------------------------------------------- AMB message v6

/** handleNativeTokens(address,address,uint256) — unlocks an Ethereum-native token on Ethereum. */
export const HANDLE_NATIVE_TOKENS = '0x272255bb'
/** handleNativeTokensAndCall(address,address,uint256,bytes) — same, then calls receiver.onTokenBridged. */
export const HANDLE_NATIVE_TOKENS_AND_CALL = '0x867f7a4d'

export type AmbMessage = {
  messageId: Hex
  sender: Hex
  executor: Hex
  gasLimit: number
  dataType: number
  sourceChainId: bigint
  destinationChainId: bigint
  data: Hex
}

/**
 * AMB v6 message layout (as emitted in UserRequestForSignature.encodedData):
 *   messageId 32 · sender 20 · executor 20 · gasLimit 4 · srcChainIdLen 1 · dstChainIdLen 1 ·
 *   dataType 1 · srcChainId (srcLen) · dstChainId (dstLen) · data (rest)
 */
export function parseAmbMessage(encoded: Hex): AmbMessage {
  const total = size(encoded)
  if (total < 79) throw new Error('Bridge message too short')
  const byte = (offset: number) => Number(BigInt(slice(encoded, offset, offset + 1)))
  const srcLen = byte(76)
  const dstLen = byte(77)
  const dataType = byte(78)
  if (srcLen < 1 || srcLen > 32 || dstLen < 1 || dstLen > 32) throw new Error('Bad chain id length in bridge message')
  const dataStart = 79 + srcLen + dstLen
  if (total < dataStart) throw new Error('Bridge message truncated')
  return {
    messageId: slice(encoded, 0, 32),
    sender: getAddress(slice(encoded, 32, 52)),
    executor: getAddress(slice(encoded, 52, 72)),
    gasLimit: Number(BigInt(slice(encoded, 72, 76))),
    dataType,
    sourceChainId: BigInt(slice(encoded, 79, 79 + srcLen)),
    destinationChainId: BigInt(slice(encoded, 79 + srcLen, dataStart)),
    data: total > dataStart ? slice(encoded, dataStart) : '0x'
  }
}

export type ReverseTransferInfo = {
  asset: BridgeAsset
  /** Final recipient on Ethereum (the user, even when the WETH router unwraps for them). */
  recipient: Hex
  /** Amount released on Ethereum (after the PulseChain bridge fee). */
  value: bigint
  /** true when WETH is unwrapped to native ETH by the WETH router. */
  unwrapEth: boolean
}

/**
 * Validate that a message is an official OmniBridge PulseChain → Ethereum token transfer for one of
 * our assets, and extract what the user will receive. Throws a user-readable error otherwise.
 */
export function describeReverseMessage(encoded: Hex): ReverseTransferInfo {
  const msg = parseAmbMessage(encoded)
  if (msg.sender.toLowerCase() !== PULSECHAIN_BRIDGE.homeMediator.toLowerCase()) {
    throw new Error('Not a PulseChain bridge token transfer (different sender contract). Use the official bridge for this one.')
  }
  if (msg.executor.toLowerCase() !== PULSECHAIN_BRIDGE.foreignMediator.toLowerCase()) {
    throw new Error('This message is not addressed to the Ethereum token bridge.')
  }
  if (msg.sourceChainId !== 369n || msg.destinationChainId !== 1n) {
    throw new Error('This message is not a PulseChain → Ethereum transfer.')
  }
  const selector = size(msg.data) >= 4 ? slice(msg.data, 0, 4).toLowerCase() : '0x'
  const body = size(msg.data) > 4 ? slice(msg.data, 4) : '0x'
  let token: Hex
  let receiver: Hex
  let value: bigint
  let extra: Hex = '0x'
  if (selector === HANDLE_NATIVE_TOKENS) {
    ;[token, receiver, value] = decodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint256' }], body)
  } else if (selector === HANDLE_NATIVE_TOKENS_AND_CALL) {
    ;[token, receiver, value, extra] = decodeAbiParameters(
      [{ type: 'address' }, { type: 'address' }, { type: 'uint256' }, { type: 'bytes' }],
      body
    )
  } else {
    throw new Error('This transfer is not one of the Ethereum tokens BagSwap supports (ETH, USDC, USDT, DAI, HEX).')
  }
  const asset = BRIDGE_ASSETS.find((item) => item.ethBridgeToken.toLowerCase() === token.toLowerCase())
  if (!asset) throw new Error('This transfer is for a token BagSwap does not list. Use the official bridge to claim it.')
  const unwrapEth =
    selector === HANDLE_NATIVE_TOKENS_AND_CALL &&
    token.toLowerCase() === ETH_WETH.toLowerCase() &&
    receiver.toLowerCase() === PULSECHAIN_BRIDGE.wethRouter.toLowerCase() &&
    size(extra) >= 20
  const recipient = unwrapEth ? getAddress(slice(extra, 0, 20)) : getAddress(receiver)
  return { asset, recipient, value, unwrapEth }
}

// ------------------------------------------------------------ receipt parse

export type SignatureRequest = { messageId: Hex; encodedData: Hex }

/** UserRequestForSignature(messageId, encodedData) emitted by the PulseChain AMB (spoofed emitters ignored). */
export function extractSignatureRequest(logs: readonly ReceiptLog[]): SignatureRequest | null {
  const amb = PULSECHAIN_BRIDGE.homeAmb.toLowerCase()
  for (const log of logs) {
    if (log.address.toLowerCase() !== amb) continue
    try {
      const decoded = decodeEventLog({
        abi: [USER_REQUEST_FOR_SIGNATURE_EVENT],
        topics: log.topics as [Hex, ...Hex[]],
        data: log.data
      })
      if (decoded.eventName !== 'UserRequestForSignature') continue
      return { messageId: decoded.args.messageId, encodedData: decoded.args.encodedData }
    } catch {
      /* not this event */
    }
  }
  return null
}

/** Amount the user sent (message value + bridge fee) from the PulseChain home-mediator logs. */
export function extractReverseSentAmount(logs: readonly ReceiptLog[], messageId: Hex): { value: bigint; fee: bigint } | null {
  const mediator = PULSECHAIN_BRIDGE.homeMediator.toLowerCase()
  let value: bigint | null = null
  let fee = 0n
  for (const log of logs) {
    if (log.address.toLowerCase() !== mediator) continue
    for (const abi of [TOKENS_BRIDGING_INITIATED_EVENT, FEE_DISTRIBUTED_EVENT] as const) {
      try {
        const decoded = decodeEventLog({ abi: [abi], topics: log.topics as [Hex, ...Hex[]], data: log.data })
        const args = decoded.args as { messageId: Hex; value?: bigint; fee?: bigint }
        if (args.messageId.toLowerCase() !== messageId.toLowerCase()) continue
        if (decoded.eventName === 'TokensBridgingInitiated') value = args.value ?? null
        if (decoded.eventName === 'FeeDistributed') fee = args.fee ?? 0n
      } catch {
        /* other event */
      }
    }
  }
  return value == null ? null : { value: value + fee, fee }
}

// --------------------------------------------------------------- signatures

const PROCESSED_BIT = 1n << 255n

/** homeAmb.numMessagesSigned(hash): low 255 bits = signatures so far, top bit = enough collected. */
export function decodeSignedCount(numMessagesSigned: bigint): { count: number; collected: boolean } {
  return { count: Number(numMessagesSigned & (PROCESSED_BIT - 1n)), collected: (numMessagesSigned & PROCESSED_BIT) !== 0n }
}

/** keccak256(encodedData): the key the PulseChain AMB stores signatures under. */
export function messageHash(encoded: Hex): Hex {
  return keccak256(encoded)
}

/**
 * Pack validator signatures the way the Ethereum AMB expects (same as the official UI and the
 * tokenbridge oracle): 1 byte count, then all v bytes, then all r words, then all s words.
 * Each input is a 65-byte r ++ s ++ v signature as returned by homeAmb.signature(hash, i).
 */
export function packSignatures(signatures: readonly Hex[]): Hex {
  const valid = signatures.filter((sig) => sig && sig !== '0x')
  if (valid.length === 0) throw new Error('No validator signatures yet')
  if (valid.length > 255) throw new Error('Too many signatures')
  const parts = valid.map((sig) => {
    const hex = sig.replace(/^0x/, '').toLowerCase()
    if (hex.length !== 130 || !/^[0-9a-f]+$/.test(hex)) throw new Error('Malformed validator signature')
    return { r: hex.slice(0, 64), s: hex.slice(64, 128), v: hex.slice(128, 130) }
  })
  const count = valid.length.toString(16).padStart(2, '0')
  return `0x${count}${parts.map((p) => p.v).join('')}${parts.map((p) => p.r).join('')}${parts.map((p) => p.s).join('')}`
}

export type ClaimCall = {
  address: Hex
  abi: typeof FOREIGN_AMB_ABI
  functionName: 'safeExecuteSignaturesWithAutoGasLimit'
  args: readonly [Hex, Hex]
}

/** The Ethereum claim: foreignAmb.safeExecuteSignaturesWithAutoGasLimit(message, packedSignatures). */
export function buildClaimCall(encoded: Hex, signatures: readonly Hex[], required: number): ClaimCall {
  const valid = signatures.filter((sig) => sig && sig !== '0x')
  if (valid.length < required) {
    throw new Error(`Only ${valid.length}/${required} validator signatures so far — wait a little and try again.`)
  }
  describeReverseMessage(encoded) // refuse to build a claim for anything that is not ours
  return {
    address: PULSECHAIN_BRIDGE.foreignAmb,
    abi: FOREIGN_AMB_ABI,
    functionName: 'safeExecuteSignaturesWithAutoGasLimit',
    args: [encoded, packSignatures(valid)]
  }
}

// ---------------------------------------------------------- state machine

export type ReverseStatus = 'sent' | 'signing' | 'ready' | 'claiming' | 'claimed' | 'failed'

export type ReverseObservation =
  | { kind: 'receipt-reverted' }
  | { kind: 'receipt-no-message' }
  | { kind: 'receipt-ok' }
  | { kind: 'signatures'; collected: boolean }
  | { kind: 'claim-submitted' }
  | { kind: 'claim-reverted' }
  | { kind: 'claim-dropped' }
  | { kind: 'relayed'; success: boolean }

/**
 * Sent → Waiting for validator signatures (signing) → Ready to claim → Claiming → Claimed.
 * "relayed" (Ethereum AMB relayedMessages = true) wins from any open state: someone — the user in
 * another tab, or anyone else, since claims are permissionless — already executed it.
 */
export function nextReverseStatus(current: ReverseStatus, obs: ReverseObservation): ReverseStatus {
  if (current === 'claimed') return current
  if (obs.kind === 'relayed') return obs.success ? 'claimed' : 'failed'
  if (current === 'failed') return current
  switch (obs.kind) {
    case 'receipt-reverted':
    case 'receipt-no-message':
      return current === 'sent' ? 'failed' : current
    case 'receipt-ok':
      return current === 'sent' ? 'signing' : current
    case 'signatures':
      return current === 'signing' && obs.collected ? 'ready' : current
    case 'claim-submitted':
      return current === 'ready' ? 'claiming' : current
    case 'claim-reverted':
    case 'claim-dropped':
      return current === 'claiming' ? 'ready' : current
  }
}

export const REVERSE_OPEN_STATUSES: readonly ReverseStatus[] = ['sent', 'signing', 'ready', 'claiming']

// ------------------------------------------------------------ misc helpers

const TX_HASH = /^0x[0-9a-fA-F]{64}$/

/** Accept a bare tx hash or a PulseScan / otter URL containing one. */
export function parsePulseTxInput(input: string): Hex | null {
  const match = input.trim().match(/0x[0-9a-fA-F]{64}/)
  if (!match) return null
  return TX_HASH.test(match[0]) ? (match[0].toLowerCase() as Hex) : null
}

/** PLS to keep for PulseChain gas: 3 × fee × send estimate, floor 1 PLS. */
export function plsGasBuffer(maxFeePerGas: bigint | null | undefined, gas: bigint): bigint {
  const floor = 10n ** 18n
  if (maxFeePerGas == null || maxFeePerGas <= 0n) return 1_000n * 10n ** 18n
  const est = maxFeePerGas * gas * 3n
  return est > floor ? est : floor
}

/** Combine reverse-direction limits: source = PulseChain home mediator, destination = Ethereum foreign mediator. */
export function combineReverseLimits(raw: {
  homeMinPerTx: bigint
  homeMaxPerTx: bigint
  homeDailyLimit: bigint
  homeSpentToday: bigint
  foreignExecutionMaxPerTx: bigint
  foreignExecutionDailyLimit: bigint
  foreignExecutedToday: bigint
}): BridgeLimits {
  const min = (a: bigint, b: bigint) => (a < b ? a : b)
  const clamp = (v: bigint) => (v > 0n ? v : 0n)
  return {
    minPerTx: raw.homeMinPerTx,
    maxPerTx: min(raw.homeMaxPerTx, raw.foreignExecutionMaxPerTx),
    remainingToday: min(
      clamp(raw.homeDailyLimit - raw.homeSpentToday),
      clamp(raw.foreignExecutionDailyLimit - raw.foreignExecutedToday)
    ),
    dailyLimit: min(raw.homeDailyLimit, raw.foreignExecutionDailyLimit)
  }
}

export function validateReverseAmount(args: {
  asset: BridgeAsset
  typed: string
  /** Balance of the bridged token on PulseChain. null = unknown / not connected. */
  balance: bigint | null
  /** Native PLS balance for gas. null = unknown. */
  plsBalance: bigint | null
  plsBuffer: bigint
  limits: BridgeLimits | null
}): AmountCheck {
  const { asset, typed, balance, plsBalance, plsBuffer, limits } = args
  const raw = parseTypedAmount(typed, asset.decimals)
  if (raw === undefined) {
    return { raw: null, error: typed.trim() && typed.trim() !== '.' ? 'Enter a valid number.' : null }
  }
  if (raw === 0n) return { raw: null, error: null }
  const fmt = (v: bigint) => `${formatTokenAmount(v, asset.decimals)} ${asset.pulseSymbol}`
  if (limits) {
    if (raw < limits.minPerTx) return { raw, error: `Minimum per transfer is ${fmt(limits.minPerTx)} (set by the bridge).` }
    if (raw > limits.maxPerTx) return { raw, error: `Maximum per transfer is ${fmt(limits.maxPerTx)} (set by the bridge).` }
    if (raw > limits.remainingToday) {
      return { raw, error: `The bridge's daily limit only has ${fmt(limits.remainingToday)} left today. Try a smaller amount or tomorrow.` }
    }
  }
  if (balance != null && raw > balance) return { raw, error: `Insufficient ${asset.pulseSymbol} (from Ethereum) balance on PulseChain.` }
  if (plsBalance != null && plsBalance < plsBuffer) {
    return { raw, error: `You need about ${formatTokenAmount(plsBuffer, 18, 0)} PLS on PulseChain for gas.` }
  }
  return { raw, error: null }
}
