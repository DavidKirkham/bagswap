/**
 * PulseChain exact-input swaps through BagSwapFeeRouter: one transaction pulls the
 * gross input, skims 30 bps, and swaps the rest. Aggregator (LI.FI) paths waive the
 * BagSwap fee rather than settling it in separate txs before the swap.
 */
import { Percent } from '@uniswap/sdk-core'
import { decodeEventLog, getAddress, zeroAddress, type PublicClient, type TransactionReceipt } from 'viem'
import { WPLS_ADDRESS } from '@/config/chain'
import { FEE_ROUTER_ABI } from '@/config/feeRouter'
import { splitFee, splitFeeShares, YBAC_BURN_ADDRESS, type FeeConfig } from '@/config/fees'
import { YBAC_ADDRESS } from '@/config/tokens'
import type { BurnPlan } from '@/lib/feeSplit'
import type { BagTrade } from '@/lib/quotes'

export type FeeRouterOrder = {
  router: `0x${string}`
  amountIn: bigint
  amountOutMin: bigint
  path: readonly `0x${string}`[]
  to: `0x${string}`
  deadline: bigint
  burnRouter: `0x${string}`
  burnPath: readonly `0x${string}`[]
  burnAmountOutMin: bigint
}

export function tradePath(trade: BagTrade): `0x${string}`[] {
  return trade.route.path.map((token) => getAddress(token.address))
}

export function minimumOut(trade: BagTrade, slippageBips: number): bigint {
  return BigInt(trade.minimumAmountOut(new Percent(slippageBips, 10_000)).quotient.toString())
}

export function burnOrderFields(
  plan: BurnPlan | null,
  burnAmount: bigint,
  slippageBips: number
): Pick<FeeRouterOrder, 'burnRouter' | 'burnPath' | 'burnAmountOutMin'> {
  const empty = { burnRouter: zeroAddress, burnPath: [] as `0x${string}`[], burnAmountOutMin: 0n }
  if (!plan || plan.kind !== 'buy-and-burn' || burnAmount === 0n) return empty
  const quoted = BigInt(plan.quote.trade.inputAmount.quotient.toString())
  if (quoted !== burnAmount) return empty
  const path = tradePath(plan.quote.trade)
  if (path.length < 2 || path.length > 4) return empty
  if (getAddress(path[path.length - 1]) !== getAddress(YBAC_ADDRESS)) return empty
  return {
    burnRouter: plan.quote.venue.router,
    burnPath: path,
    burnAmountOutMin: minimumOut(plan.quote.trade, slippageBips)
  }
}

type Preview = {
  feeAmount: bigint
  netAmount: bigint
  treasuryAmount: bigint
  burnAmount: bigint
}

function asPreview(value: unknown): Preview {
  if (Array.isArray(value)) {
    return {
      feeAmount: value[0] as bigint,
      netAmount: value[1] as bigint,
      treasuryAmount: value[2] as bigint,
      burnAmount: value[3] as bigint
    }
  }
  return value as Preview
}

export async function assertFeeRouterMatches(args: {
  client: PublicClient
  feeRouter: `0x${string}`
  fee: FeeConfig
  gross: bigint
  netAmount: bigint
  venueRouter: `0x${string}`
  burnRouter: `0x${string}`
}): Promise<void> {
  if (!args.fee.enabled || !args.fee.recipient) throw new Error('BagSwap fee is off for this build.')
  const feeRouter = args.feeRouter
  const abi = FEE_ROUTER_ABI
  const [feeBps, treasury, ybac, burn, wpls, paused, venueOk, previewRaw, burnOk] = await args.client.multicall({
    allowFailure: false,
    contracts: [
      { address: feeRouter, abi, functionName: 'feeBps' },
      { address: feeRouter, abi, functionName: 'treasury' },
      { address: feeRouter, abi, functionName: 'ybac' },
      { address: feeRouter, abi, functionName: 'burnAddress' },
      { address: feeRouter, abi, functionName: 'wpls' },
      { address: feeRouter, abi, functionName: 'paused' },
      { address: feeRouter, abi, functionName: 'allowedRouter', args: [args.venueRouter] },
      { address: feeRouter, abi, functionName: 'previewFee', args: [args.gross] },
      { address: feeRouter, abi, functionName: 'allowedRouter', args: [args.burnRouter] }
    ]
  })

  if (Number(feeBps) !== args.fee.bps) throw new Error('Fee router rate does not match this build.')
  if (getAddress(treasury) !== getAddress(args.fee.recipient)) {
    throw new Error('Fee router treasury does not match this build.')
  }
  if (getAddress(ybac) !== getAddress(YBAC_ADDRESS)) throw new Error('Fee router YBAC does not match this build.')
  if (getAddress(burn) !== YBAC_BURN_ADDRESS) throw new Error('Fee router burn address does not match this build.')
  if (getAddress(wpls) !== getAddress(WPLS_ADDRESS)) throw new Error('Fee router WPLS does not match PulseChain.')
  if (paused) throw new Error('BagSwap fee router is paused.')
  if (!venueOk) throw new Error('This venue is not allowed by the BagSwap fee router.')
  if (args.burnRouter !== zeroAddress && !burnOk) {
    throw new Error('YBAC burn venue is not allowed by the fee router.')
  }

  const preview = asPreview(previewRaw)
  const local = splitFee(args.gross, args.fee.bps)
  const shares = splitFeeShares(local.feeAmount)
  if (preview.feeAmount !== local.feeAmount || preview.netAmount !== local.netAmount || preview.netAmount !== args.netAmount) {
    throw new Error('Fee router split does not match the quote. Refresh and try again.')
  }
  if (preview.treasuryAmount !== shares.treasuryAmount || preview.burnAmount !== shares.burnAmount) {
    throw new Error('Fee router 50/50 split does not match this build.')
  }
}

export function feeFallbackWarning(
  receipt: TransactionReceipt,
  feeRouter: `0x${string}`,
  expectedBurn: boolean
): string | null {
  if (!expectedBurn) return null
  const router = getAddress(feeRouter)
  for (const log of receipt.logs) {
    if (getAddress(log.address) !== router) continue
    try {
      const decoded = decodeEventLog({ abi: FEE_ROUTER_ABI, data: log.data, topics: log.topics })
      if (decoded.eventName !== 'FeeSettled') continue
      return decoded.args.burned
        ? null
        : 'YBAC buy-and-burn did not complete inside the swap. That half was sent to treasury.'
    } catch {
      // Not this event.
    }
  }
  return 'Could not confirm the YBAC burn in this swap. Check the transaction on PulseScan.'
}
