/**
 * On-chain side of the gas drop. Everything is re-read from public RPCs; nothing from the
 * client is trusted except the Ethereum tx hash.
 *
 * verifyBridge(ethTx):
 *  1. Ethereum tx input contains the bagswap.me marker (src/lib/gasDrop.ts).
 *  2. Receipt succeeded and has TokensBridgingInitiated from the official Ethereum mediator
 *     for one of the five supported assets.
 *  3. PulseChain homeAmb.messageCallStatus(messageId) == true, and the PulseChain mediator's
 *     TokensBridged(messageId) gives the recipient and the amount actually received.
 * The drop always goes to that event's recipient, never to an address from the request.
 */
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  defineChain,
  fallback,
  getAddress,
  http,
  parseAbi,
  zeroAddress,
  type Hex,
  type PublicClient
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import {
  AMB_ABI,
  BRIDGE_ASSETS,
  PULSECHAIN_BRIDGE,
  TOKENS_BRIDGED_EVENT,
  TOKENS_BRIDGING_INITIATED_EVENT,
  type BridgeAsset
} from '../../src/config/bridge.js'
import { hasGasDropMarker, type GasDropReason } from '../../src/lib/gasDrop.js'

export type BridgeFacts = {
  asset: BridgeAsset
  /** Raw amount minted on PulseChain (TokensBridged.value). */
  received: bigint
  recipient: Hex
  /** Ethereum wallet that started the bridge (see senderOf). */
  sender: Hex
  ethTimestamp: number
  messageId: Hex
  hasMarker: boolean
}

export type BridgeCheck =
  | { kind: 'ok'; facts: BridgeFacts }
  | { kind: 'pending' }
  | { kind: 'final'; reason: GasDropReason }

export interface GasDropChain {
  /** null = tx not visible yet; otherwise whether its input carries the marker. */
  txHasMarker(ethTx: Hex): Promise<boolean | null>
  verifyBridge(ethTx: Hex): Promise<BridgeCheck>
  priceUsd(asset: BridgeAsset): Promise<number | null>
  recipientState(address: Hex): Promise<{ balanceWei: bigint; isContract: boolean }>
  walletBalance(): Promise<bigint>
  /** PLS kept for the drop transfer's own gas. */
  gasReserveWei(): bigint
  /** Broadcast a plain PLS transfer from the drop wallet; resolves with the tx hash. */
  sendDrop(to: Hex, valueWei: bigint): Promise<Hex>
}

// ------------------------------------------------------------------ pure helpers (tested)

type LogLike = { address: string; topics: readonly Hex[] | Hex[]; data: Hex }

/** TokensBridgingInitiated from the official Ethereum mediator, for a supported asset. */
export function findBridgeInitiated(logs: readonly LogLike[]): { asset: BridgeAsset; sender: Hex; value: bigint; messageId: Hex } | null {
  const mediator = PULSECHAIN_BRIDGE.foreignMediator.toLowerCase()
  for (const log of logs) {
    if (log.address.toLowerCase() !== mediator) continue
    try {
      const { args } = decodeEventLog({ abi: [TOKENS_BRIDGING_INITIATED_EVENT], topics: log.topics as [Hex, ...Hex[]], data: log.data })
      const asset = BRIDGE_ASSETS.find((a) => a.ethBridgeToken.toLowerCase() === args.token.toLowerCase())
      if (!asset) continue
      return { asset, sender: getAddress(args.sender), value: args.value, messageId: args.messageId }
    } catch {
      /* other event */
    }
  }
  return null
}

/** TokensBridged(messageId) from the official PulseChain mediator, matching the asset. */
export function findBridgeArrival(logs: readonly LogLike[], messageId: Hex, asset: BridgeAsset): { recipient: Hex; value: bigint } | null {
  const mediator = PULSECHAIN_BRIDGE.homeMediator.toLowerCase()
  for (const log of logs) {
    if (log.address.toLowerCase() !== mediator) continue
    try {
      const { args } = decodeEventLog({ abi: [TOKENS_BRIDGED_EVENT], topics: log.topics as [Hex, ...Hex[]], data: log.data })
      if (args.messageId.toLowerCase() !== messageId.toLowerCase()) continue
      if (args.token.toLowerCase() !== asset.pulseAddress.toLowerCase()) continue
      return { recipient: getAddress(args.recipient), value: args.value }
    } catch {
      /* other event */
    }
  }
  return null
}

/**
 * The Ethereum wallet behind a bridge. For ERC-20s the mediator's `sender` is the caller
 * (the EOA, or the Safe / smart account). For native ETH the caller is the WETH router,
 * so fall back to the transaction's signer.
 */
export function senderOf(eventSender: Hex, txFrom: Hex): Hex {
  return eventSender.toLowerCase() === PULSECHAIN_BRIDGE.wethRouter.toLowerCase() ? getAddress(txFrom) : getAddress(eventSender)
}

// ------------------------------------------------------------------ RPC implementation

const ETH_RPCS = ['https://ethereum.publicnode.com', 'https://eth.llamarpc.com']
const PLS_RPCS = ['https://rpc.pulsechain.com', 'https://pulsechain-rpc.publicnode.com']

function urls(configured: (string | undefined)[], defaults: string[]): string[] {
  const list = configured.map((u) => u?.trim()).filter((u): u is string => Boolean(u && /^https:\/\//.test(u)))
  return [...new Set([...list, ...defaults])]
}

export const pulsechain = defineChain({
  id: 369,
  name: 'PulseChain',
  nativeCurrency: { name: 'Pulse', symbol: 'PLS', decimals: 18 },
  rpcUrls: { default: { http: PLS_RPCS } }
})

const CHAINLINK_ETH_USD = '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419' as const
/** Uniswap V2 HEX/WETH and HEX/USDC on Ethereum (token0 = HEX in both; checked on-chain 2026-09-27). */
const UNI_HEX_WETH = '0x55D5c232D921B9eAA6b37b5845E439aCD04b4DBa' as const
const UNI_HEX_USDC = '0xF6DCdce0ac3001B2f67F750bc64ea5beB37B5824' as const
const FEED_ABI = parseAbi(['function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)'])
const PAIR_ABI = parseAbi(['function getReserves() view returns (uint112, uint112, uint32)'])
const PLS_BLOCK_SECONDS = 10
const LOG_WINDOW = 5_000n
/** Transfer gas (21,000) at up to 2,000,000 gwei, rounded up. */
const GAS_RESERVE_WEI = 50n * 10n ** 18n
const DEFAULT_MAX_FEE_WEI = 2_000_000n * 10n ** 9n

export type RpcChainOptions = {
  env?: Record<string, string | undefined>
  privateKey?: Hex | null
}

export function createRpcChain(options: RpcChainOptions = {}): GasDropChain & { inspectBridge(ethTx: Hex): Promise<BridgeCheck> } {
  const env = options.env ?? process.env
  const eth = createPublicClient({
    transport: fallback(urls([env.ETH_RPC], ETH_RPCS).map((u) => http(u, { timeout: 6_000, retryCount: 1 })))
  }) as PublicClient
  const plsUrls = urls([env.PULSECHAIN_RPC, env.VITE_PULSECHAIN_RPC], PLS_RPCS)
  const pls = createPublicClient({
    chain: pulsechain,
    transport: fallback(plsUrls.map((u) => http(u, { timeout: 6_000, retryCount: 1 })))
  }) as PublicClient
  const account = options.privateKey ? privateKeyToAccount(options.privateKey) : null
  const maxFeeWei = (() => {
    const gwei = Number(env.GAS_DROP_MAX_GWEI)
    return Number.isFinite(gwei) && gwei > 0 ? BigInt(Math.floor(gwei)) * 10n ** 9n : DEFAULT_MAX_FEE_WEI
  })()

  async function ethUsd(): Promise<number | null> {
    try {
      const [, answer, , updatedAt] = await eth.readContract({ address: CHAINLINK_ETH_USD, abi: FEED_ABI, functionName: 'latestRoundData' })
      if (answer <= 0n || Date.now() / 1000 - Number(updatedAt) > 3 * 3600) return null
      return Number(answer) / 1e8
    } catch {
      return null
    }
  }

  async function findArrival(messageId: Hex, asset: BridgeAsset, ethTimestamp: number) {
    const head = await pls.getBlock()
    const behind = BigInt(Math.max(0, Math.floor((Number(head.timestamp) - ethTimestamp) / PLS_BLOCK_SECONDS)))
    let from = head.number - behind - 600n
    if (from < 0n) from = 0n
    while (from <= head.number) {
      const to = from + LOG_WINDOW - 1n < head.number ? from + LOG_WINDOW - 1n : head.number
      const logs = await pls.getLogs({ address: PULSECHAIN_BRIDGE.homeMediator, event: TOKENS_BRIDGED_EVENT, args: { messageId }, fromBlock: from, toBlock: to })
      const hit = findBridgeArrival(logs as unknown as LogLike[], messageId, asset)
      if (hit) return hit
      from = to + 1n
    }
    return null
  }

  /**
   * Full check of one Ethereum tx. With stopWithoutMarker, unmarked txs end early (cheap);
   * without it the bridge is still verified end to end (used by the read-only mainnet test).
   */
  async function inspectBridge(ethTx: Hex, stopWithoutMarker: boolean): Promise<BridgeCheck> {
    let tx
    try {
      tx = await eth.getTransaction({ hash: ethTx })
    } catch {
      return { kind: 'pending' }
    }
    const hasMarker = hasGasDropMarker(tx.input)
    if (!hasMarker && stopWithoutMarker) return { kind: 'final', reason: 'no-marker' }
    let receipt
    try {
      receipt = await eth.getTransactionReceipt({ hash: ethTx })
    } catch {
      return { kind: 'pending' }
    }
    if (receipt.status !== 'success') return { kind: 'final', reason: 'eth-failed' }
    const started = findBridgeInitiated(receipt.logs as unknown as LogLike[])
    if (!started) return { kind: 'final', reason: 'not-bridge' }
    const block = await eth.getBlock({ blockNumber: receipt.blockNumber })
    const ethTimestamp = Number(block.timestamp)
    const arrived = await pls.readContract({ address: PULSECHAIN_BRIDGE.homeAmb, abi: AMB_ABI, functionName: 'messageCallStatus', args: [started.messageId] })
    if (!arrived) {
      const failed = await pls
        .readContract({ address: PULSECHAIN_BRIDGE.homeAmb, abi: AMB_ABI, functionName: 'failedMessageSender', args: [started.messageId] })
        .catch(() => zeroAddress)
      return failed && failed !== zeroAddress ? { kind: 'final', reason: 'bridge-failed' } : { kind: 'pending' }
    }
    const hit = await findArrival(started.messageId, started.asset, ethTimestamp)
    if (!hit) return { kind: 'pending' }
    return {
      kind: 'ok',
      facts: {
        asset: started.asset,
        received: hit.value,
        recipient: hit.recipient,
        sender: senderOf(started.sender, tx.from),
        ethTimestamp,
        messageId: started.messageId,
        hasMarker
      }
    }
  }

  return {
    async txHasMarker(ethTx) {
      try {
        const tx = await eth.getTransaction({ hash: ethTx })
        return hasGasDropMarker(tx.input)
      } catch {
        return null
      }
    },

    verifyBridge: async (ethTx) => {
      const check = await inspectBridge(ethTx, true)
      return check.kind === 'ok' && !check.facts.hasMarker ? { kind: 'final', reason: 'no-marker' } : check
    },

    inspectBridge: (ethTx) => inspectBridge(ethTx, false),

    async priceUsd(asset) {
      if (asset.key === 'USDC' || asset.key === 'USDT' || asset.key === 'DAI') return 1
      const eUsd = await ethUsd()
      if (asset.key === 'ETH') return eUsd
      if (asset.key !== 'HEX') return null
      const prices: number[] = []
      try {
        const [hex, weth] = await eth.readContract({ address: UNI_HEX_WETH, abi: PAIR_ABI, functionName: 'getReserves' })
        // ≥ 20 WETH of depth, otherwise ignore the pool
        if (eUsd != null && hex > 0n && weth >= 20n * 10n ** 18n) prices.push((Number(weth) / 1e18 / (Number(hex) / 1e8)) * eUsd)
      } catch {
        /* skip */
      }
      try {
        const [hex, usdc] = await eth.readContract({ address: UNI_HEX_USDC, abi: PAIR_ABI, functionName: 'getReserves' })
        // ≥ 20,000 USDC of depth
        if (hex > 0n && usdc >= 20_000n * 10n ** 6n) prices.push(Number(usdc) / 1e6 / (Number(hex) / 1e8))
      } catch {
        /* skip */
      }
      if (prices.length === 0) return null
      const lo = Math.min(...prices)
      const hi = Math.max(...prices)
      if (hi > lo * 1.25) return null // pools disagree; don't guess
      return lo // conservative
    },

    async recipientState(address) {
      const [balanceWei, code] = await Promise.all([pls.getBalance({ address }), pls.getCode({ address })])
      return { balanceWei, isContract: Boolean(code && code !== '0x') }
    },

    async walletBalance() {
      if (!account) return 0n
      return pls.getBalance({ address: account.address })
    },

    gasReserveWei() {
      return GAS_RESERVE_WEI
    },

    async sendDrop(to, valueWei) {
      if (!account) throw new Error('drop wallet not configured')
      const wallet = createWalletClient({ account, chain: pulsechain, transport: http(plsUrls[0], { timeout: 10_000 }) })
      const fees = await pls.estimateFeesPerGas()
      const maxFeePerGas = fees.maxFeePerGas ?? fees.gasPrice ?? 0n
      if (maxFeePerGas <= 0n || maxFeePerGas > maxFeeWei) throw new Error('PulseChain gas price above the drop ceiling')
      const nonce = await pls.getTransactionCount({ address: account.address, blockTag: 'pending' })
      return wallet.sendTransaction({
        to: getAddress(to),
        value: valueWei,
        gas: 21_000n,
        nonce,
        maxFeePerGas,
        maxPriorityFeePerGas: fees.maxPriorityFeePerGas && fees.maxPriorityFeePerGas < maxFeePerGas ? fees.maxPriorityFeePerGas : maxFeePerGas
      })
    }
  }
}
