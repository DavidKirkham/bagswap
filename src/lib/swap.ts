/**
 * Swap-call construction for PulseChain V2-compatible routers
 * (`swapExactTokensForTokens` / ETH variants, slippage, deadline).
 */
import { Currency, Percent, TradeType } from '@uniswap/sdk-core'
import { Router } from '@uniswap/v2-sdk'
import { PULSEX_V2 } from '@/config/chain'
import type { BagTrade } from './quotes'
import { isWrapPair } from './currency'

export function slippagePercent(bips: number): Percent {
  return new Percent(bips, 10_000)
}

export function deadlineTimestamp(minutes: number): bigint {
  return BigInt(Math.floor(Date.now() / 1000) + minutes * 60)
}

export function buildSwapCall(trade: BagTrade, allowedSlippageBips: number, recipient: `0x${string}`, ttlMinutes: number) {
  return Router.swapCallParameters(trade, {
    feeOnTransfer: false, // FoT unsupported — assertNoTransferTax fails closed before send
    allowedSlippage: slippagePercent(allowedSlippageBips),
    recipient,
    ttl: ttlMinutes * 60
  })
}

export function isExactInput(trade: BagTrade): boolean {
  return trade.tradeType === TradeType.EXACT_INPUT
}

export function wrapKind(input?: Currency, output?: Currency): 'wrap' | 'unwrap' | null {
  if (!input || !output || !isWrapPair(input, output)) return null
  return input.isNative ? 'wrap' : 'unwrap'
}

export const ROUTER = PULSEX_V2.router
