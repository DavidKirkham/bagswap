/**
 * Pure helpers for the Ethereum → PulseChain bridge tab: validation, limits,
 * tx building and receipt parsing. No React / wagmi imports so the checks in
 * scripts/check-bridge.ts can run under plain Node.
 */
import { decodeEventLog, formatUnits, getAddress, isAddress, zeroAddress } from 'viem'
import {
  BRIDGE_ASSETS,
  ETH_WETH,
  FOREIGN_MEDIATOR_ABI,
  PULSECHAIN_BRIDGE,
  WETH_ROUTER_ABI,
  type BridgeAsset
} from '../config/bridge.ts'
import { parseTypedAmount } from './parseAmount.ts'

export type Hex = `0x${string}`

export type BridgeLimits = {
  /** Smallest amount the Ethereum mediator accepts per transfer. */
  minPerTx: bigint
  /** min(Ethereum maxPerTx, PulseChain executionMaxPerTx). */
  maxPerTx: bigint
  /** Amount that can still be bridged today on both sides. */
  remainingToday: bigint
  /** min(Ethereum dailyLimit, PulseChain executionDailyLimit). */
  dailyLimit: bigint
}

/** Combine the raw on-chain reads the same way the official bridge UI does. */
export function combineLimits(raw: {
  foreignMinPerTx: bigint
  foreignMaxPerTx: bigint
  foreignDailyLimit: bigint
  foreignSpentToday: bigint
  homeExecutionMaxPerTx: bigint
  homeExecutionDailyLimit: bigint
  homeExecutedToday: bigint
}): BridgeLimits {
  const min = (a: bigint, b: bigint) => (a < b ? a : b)
  const clamp = (v: bigint) => (v > 0n ? v : 0n)
  return {
    minPerTx: raw.foreignMinPerTx,
    maxPerTx: min(raw.foreignMaxPerTx, raw.homeExecutionMaxPerTx),
    remainingToday: min(
      clamp(raw.foreignDailyLimit - raw.foreignSpentToday),
      clamp(raw.homeExecutionDailyLimit - raw.homeExecutedToday)
    ),
    dailyLimit: min(raw.foreignDailyLimit, raw.homeExecutionDailyLimit)
  }
}

// ---------------------------------------------------------------- recipient

export type RecipientCheck =
  | { ok: true; address: Hex; custom: boolean }
  | { ok: false; reason: string }

const BLOCKED_RECIPIENTS = new Set(
  [
    PULSECHAIN_BRIDGE.foreignMediator,
    PULSECHAIN_BRIDGE.homeMediator,
    PULSECHAIN_BRIDGE.foreignAmb,
    PULSECHAIN_BRIDGE.homeAmb,
    PULSECHAIN_BRIDGE.wethRouter,
    PULSECHAIN_BRIDGE.feeManagerAtVerification,
    ETH_WETH,
    ...BRIDGE_ASSETS.flatMap((asset) => [asset.ethBridgeToken, asset.pulseAddress])
  ].map((address) => address.toLowerCase())
)

/**
 * Recipient on PulseChain. Empty input falls back to the connected wallet.
 * Mixed-case input must pass the EIP-55 checksum; all-lower / all-upper is accepted.
 */
export function resolveRecipient(input: string, connected?: string | null): RecipientCheck {
  const raw = input.trim()
  if (!raw) {
    if (connected && isAddress(connected, { strict: false })) {
      return { ok: true, address: getAddress(connected), custom: false }
    }
    return { ok: false, reason: 'Connect a wallet or enter a PulseChain address.' }
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) return { ok: false, reason: 'Not a valid 0x address (42 characters).' }
  const body = raw.slice(2)
  const mixedCase = body !== body.toLowerCase() && body !== body.toUpperCase()
  if (mixedCase && !isAddress(raw, { strict: true })) {
    return { ok: false, reason: 'Address checksum does not match — copy it again.' }
  }
  const address = getAddress(raw.toLowerCase())
  if (address === zeroAddress) return { ok: false, reason: 'Cannot send to the zero address.' }
  if (BLOCKED_RECIPIENTS.has(address.toLowerCase())) {
    return { ok: false, reason: 'That is a bridge or token contract, not a wallet. Funds sent there are lost.' }
  }
  const custom = !connected || connected.toLowerCase() !== address.toLowerCase()
  return { ok: true, address, custom }
}

// ------------------------------------------------------------------- amount

/** Observed ~199k gas for wrapAndRelayTokens / relayTokens; padded. */
export const BRIDGE_GAS_LIMIT_ESTIMATE = 250_000n
/** Never leave less than this much ETH behind when bridging native ETH. */
export const MIN_ETH_GAS_BUFFER = 2n * 10n ** 15n // 0.002 ETH
/** Used when the fee estimate is unavailable. */
export const DEFAULT_ETH_GAS_BUFFER = 5n * 10n ** 15n // 0.005 ETH

/** ETH kept aside for gas: 3× (maxFeePerGas × gas estimate) so a fee spike does not strand the tx. */
export function ethGasBuffer(maxFeePerGas?: bigint | null): bigint {
  if (maxFeePerGas == null || maxFeePerGas <= 0n) return DEFAULT_ETH_GAS_BUFFER
  const est = maxFeePerGas * BRIDGE_GAS_LIMIT_ESTIMATE * 3n
  return est > MIN_ETH_GAS_BUFFER ? est : MIN_ETH_GAS_BUFFER
}

/** Largest amount the MAX button should fill. */
export function maxBridgeable(asset: BridgeAsset, balance: bigint, gasBuffer: bigint): bigint {
  if (asset.ethAddress !== null) return balance > 0n ? balance : 0n
  return balance > gasBuffer ? balance - gasBuffer : 0n
}

export function formatTokenAmount(value: bigint, decimals: number, maxFraction = 6): string {
  const text = formatUnits(value, decimals)
  const [whole, frac = ''] = text.split('.')
  const trimmed = frac.slice(0, maxFraction).replace(/0+$/, '')
  const wholeGrouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  if (!trimmed && value > 0n && whole === '0') return text // keep dust visible
  return trimmed ? `${wholeGrouped}.${trimmed}` : wholeGrouped
}

export type AmountCheck = { raw: bigint | null; error: string | null }

export function validateBridgeAmount(args: {
  asset: BridgeAsset
  typed: string
  /** Balance of the asset on Ethereum (native ETH for ETH). null = unknown / not connected. */
  balance: bigint | null
  /** Native ETH balance for gas. null = unknown. */
  ethBalance: bigint | null
  gasBuffer: bigint
  limits: BridgeLimits | null
}): AmountCheck {
  const { asset, typed, balance, ethBalance, gasBuffer, limits } = args
  const raw = parseTypedAmount(typed, asset.decimals)
  if (raw === undefined) {
    return { raw: null, error: typed.trim() && typed.trim() !== '.' ? 'Enter a valid number.' : null }
  }
  if (raw === 0n) return { raw: null, error: null }
  const fmt = (v: bigint) => `${formatTokenAmount(v, asset.decimals)} ${asset.symbol}`
  if (limits) {
    if (raw < limits.minPerTx) return { raw, error: `Minimum per transfer is ${fmt(limits.minPerTx)} (set by the bridge).` }
    if (raw > limits.maxPerTx) return { raw, error: `Maximum per transfer is ${fmt(limits.maxPerTx)} (set by the bridge).` }
    if (raw > limits.remainingToday) {
      return { raw, error: `The bridge's daily limit only has ${fmt(limits.remainingToday)} left today. Try a smaller amount or tomorrow.` }
    }
  }
  if (balance != null && raw > balance) return { raw, error: `Insufficient ${asset.symbol} balance on Ethereum.` }
  if (asset.ethAddress === null) {
    if (balance != null && raw + gasBuffer > balance) {
      return { raw, error: `Leave about ${formatTokenAmount(gasBuffer, 18)} ETH for Ethereum gas. Max is ${fmt(maxBridgeable(asset, balance, gasBuffer))}.` }
    }
  } else if (ethBalance != null && ethBalance < gasBuffer) {
    return { raw, error: `You need about ${formatTokenAmount(gasBuffer, 18)} ETH on Ethereum for gas (approve + bridge).` }
  }
  return { raw, error: null }
}

// ------------------------------------------------------------------ tx build

export type BridgeCall =
  | {
      kind: 'native'
      address: Hex
      abi: typeof WETH_ROUTER_ABI
      functionName: 'wrapAndRelayTokens'
      args: readonly [Hex]
      value: bigint
    }
  | {
      kind: 'erc20'
      address: Hex
      abi: typeof FOREIGN_MEDIATOR_ABI
      functionName: 'relayTokens'
      args: readonly [Hex, Hex, bigint]
      value?: undefined
    }

/** Exactly what the official bridge UI sends for Ethereum-native assets. */
export function buildBridgeCall(asset: BridgeAsset, amount: bigint, recipient: Hex): BridgeCall {
  if (amount <= 0n) throw new Error('Amount must be positive')
  const receiver = getAddress(recipient)
  if (receiver === zeroAddress) throw new Error('Recipient required')
  if (asset.ethAddress === null) {
    return {
      kind: 'native',
      address: PULSECHAIN_BRIDGE.wethRouter,
      abi: WETH_ROUTER_ABI,
      functionName: 'wrapAndRelayTokens',
      args: [receiver],
      value: amount
    }
  }
  return {
    kind: 'erc20',
    address: PULSECHAIN_BRIDGE.foreignMediator,
    abi: FOREIGN_MEDIATOR_ABI,
    functionName: 'relayTokens',
    args: [getAddress(asset.ethAddress), receiver, amount]
  }
}

export type ApprovalStep = { kind: 'reset' | 'approve'; amount: bigint }

/**
 * Exact-amount allowance for the Ethereum mediator (never unlimited).
 * USDT-style tokens need approve(0) first when a smaller non-zero allowance exists.
 */
export function planApprovals(asset: BridgeAsset, allowance: bigint, amount: bigint): ApprovalStep[] {
  if (asset.ethAddress === null) return []
  if (allowance >= amount) return []
  const steps: ApprovalStep[] = []
  if (asset.approveResetRequired && allowance > 0n) steps.push({ kind: 'reset', amount: 0n })
  steps.push({ kind: 'approve', amount })
  return steps
}

// ------------------------------------------------------------ receipt parse

export type ReceiptLog = { address: string; topics: readonly Hex[] | Hex[]; data: Hex }

/** messageId from the Ethereum mediator's TokensBridgingInitiated event. */
export function extractBridgeMessage(logs: readonly ReceiptLog[]): { messageId: Hex; token: Hex; value: bigint } | null {
  const mediator = PULSECHAIN_BRIDGE.foreignMediator.toLowerCase()
  for (const log of logs) {
    if (log.address.toLowerCase() !== mediator) continue
    try {
      const decoded = decodeEventLog({
        abi: FOREIGN_MEDIATOR_ABI,
        eventName: 'TokensBridgingInitiated',
        topics: log.topics as [Hex, ...Hex[]],
        data: log.data
      })
      return { messageId: decoded.args.messageId, token: decoded.args.token, value: decoded.args.value }
    } catch {
      /* not this event */
    }
  }
  return null
}

/** Minutes since submit, floored, never negative. */
export function elapsedMinutes(submittedAt: number, now: number): number {
  return Math.max(0, Math.floor((now - submittedAt) / 60_000))
}
