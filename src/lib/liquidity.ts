/**
 * PulseX V2 add-liquidity amounts.
 *
 * The router refunds the surplus token only when that surplus is still inside
 * amountAMin/amountBMin. Those minimums are a slippage haircut on the desired
 * amounts, so typing two independent amounts that miss the reserve ratio by
 * more than slippage reverts with INSUFFICIENT_A_AMOUNT or INSUFFICIENT_B_AMOUNT.
 * Quote the dependent amount from reserves first.
 */
import type { PublicClient } from 'viem'
import { isAddress, zeroAddress } from 'viem'
import { ERC20_ABI, FACTORY_ABI, PAIR_ABI } from '@/config/abis'
import { PULSEX_V2, WPLS_ADDRESS } from '@/config/chain'
import { isNativeListed, type ListedToken } from '@/config/tokens'
import { revertReason } from '@/lib/simulate'

/** Leave 1 PLS for gas when MAX is used on native PLS. */
export const NATIVE_MAX_BUFFER = 10n ** 18n

export type LiquidityQuote =
  | { mode: 'invalid'; message: string }
  | { mode: 'empty' }
  | { mode: 'priced'; amountA: bigint; amountB: bigint }

export function poolTokenAddress(token: ListedToken): `0x${string}` {
  if (isNativeListed(token)) return WPLS_ADDRESS
  if (!isAddress(token.address)) throw new Error(`${token.symbol} is not a valid token address.`)
  return token.address
}

export function quoteCounterAmount(amountIn: bigint, reserveIn: bigint, reserveOut: bigint): bigint {
  if (amountIn <= 0n || reserveIn <= 0n || reserveOut <= 0n) return 0n
  return (amountIn * reserveOut) / reserveIn
}

export function slippageMin(amount: bigint, bips: number): bigint {
  const clamped = BigInt(Math.max(0, Math.min(10_000, Math.floor(bips))))
  return (amount * (10_000n - clamped)) / 10_000n
}

export function formatExactUnits(value: bigint, decimals: number): string {
  if (value <= 0n) return '0'
  const scale = 10n ** BigInt(decimals)
  const whole = value / scale
  const fraction = (value % scale).toString().padStart(decimals, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole.toString()
}

export function maxSpendable(token: ListedToken, balance: bigint): bigint {
  if (!isNativeListed(token) || balance <= NATIVE_MAX_BUFFER) return balance > 0n ? balance : 0n
  return balance - NATIVE_MAX_BUFFER
}

export async function quoteAddLiquidity(
  client: PublicClient,
  tokenA: ListedToken,
  tokenB: ListedToken,
  independent: 'A' | 'B',
  amountIndependent: bigint
): Promise<LiquidityQuote> {
  let addressA: `0x${string}`
  let addressB: `0x${string}`
  try {
    addressA = poolTokenAddress(tokenA)
    addressB = poolTokenAddress(tokenB)
  } catch (err) {
    return { mode: 'invalid', message: err instanceof Error ? err.message : 'Invalid token.' }
  }
  if (addressA.toLowerCase() === addressB.toLowerCase()) {
    return {
      mode: 'invalid',
      message: 'Choose two different tokens. PLS and WPLS are the same pool asset.'
    }
  }
  if (amountIndependent <= 0n) return { mode: 'invalid', message: 'Enter an amount greater than 0.' }

  const pair = await client.readContract({
    address: PULSEX_V2.factory,
    abi: FACTORY_ABI,
    functionName: 'getPair',
    args: [addressA, addressB]
  })
  if (pair === zeroAddress) return { mode: 'empty' }

  const [token0, reserves] = await Promise.all([
    client.readContract({ address: pair, abi: PAIR_ABI, functionName: 'token0' }),
    client.readContract({ address: pair, abi: PAIR_ABI, functionName: 'getReserves' })
  ])
  const [reserve0, reserve1] = reserves
  const aIs0 = token0.toLowerCase() === addressA.toLowerCase()
  const reserveA = aIs0 ? reserve0 : reserve1
  const reserveB = aIs0 ? reserve1 : reserve0
  if (reserveA === 0n || reserveB === 0n) return { mode: 'empty' }

  const reserveIn = independent === 'A' ? reserveA : reserveB
  const reserveOut = independent === 'A' ? reserveB : reserveA
  const dependent = quoteCounterAmount(amountIndependent, reserveIn, reserveOut)
  if (dependent === 0n) {
    const symbol = independent === 'A' ? tokenA.symbol : tokenB.symbol
    return { mode: 'invalid', message: `That ${symbol} amount is too small for this pool.` }
  }
  return independent === 'A'
    ? { mode: 'priced', amountA: amountIndependent, amountB: dependent }
    : { mode: 'priced', amountA: dependent, amountB: amountIndependent }
}

export async function readWalletBalance(client: PublicClient, token: ListedToken, owner: `0x${string}`): Promise<bigint> {
  if (isNativeListed(token)) return client.getBalance({ address: owner })
  return client.readContract({
    address: poolTokenAddress(token),
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: [owner]
  })
}

export function explainLiquidityRevert(reason: string): string {
  if (
    reason.startsWith('Not enough ') ||
    reason.startsWith('Enter ') ||
    reason.startsWith('No PulseX') ||
    reason.startsWith('Choose two') ||
    reason.startsWith('That ') ||
    reason.startsWith('Could not') ||
    reason.startsWith('Switch wallet') ||
    reason.startsWith('The liquidity transaction') ||
    reason.startsWith('The router could not') ||
    reason.startsWith('Those amounts') ||
    reason.startsWith('The wallet does not') ||
    reason.startsWith('That deadline') ||
    reason.startsWith('The router call')
  ) {
    return reason
  }
  const text = reason.toLowerCase()
  if (text.includes('insufficient_a_amount') || text.includes('insufficient_b_amount')) {
    return `Those amounts miss the pool price by more than your slippage (${cleanReason(reason)}). Review the quoted amounts and try again.`
  }
  if (text.includes('transferfrom') || text.includes('transfer_from_failed') || text.includes('transfer from failed')) {
    return `The router could not pull the tokens (${cleanReason(reason)}). Check the wallet balance and approve both tokens for the PulseX V2 router.`
  }
  if (text.includes('insufficient funds') || text.includes('gas required exceeds')) {
    return 'The wallet does not have enough PLS to cover this amount plus gas. Leave some PLS for the transaction fee.'
  }
  if (text.includes('expired')) return 'That deadline has already passed. Submit again.'
  if (text.includes('identical_addresses')) return 'Choose two different tokens. PLS and WPLS are the same pool asset.'
  if (text.includes('insufficient_liquidity') || text.includes('insufficient_amount')) {
    return 'Enter a larger amount. The pool quote rounded down to zero.'
  }
  if (/unknown error occurred/i.test(reason) || reason.trim() === 'Simulation failed') {
    return 'The liquidity transaction would fail, and the network did not return a reason. Confirm the wallet is on PulseChain, both balances cover the amounts, and both tokens are approved for the PulseX V2 router.'
  }
  if (/returned no data/i.test(reason)) {
    return 'The router call could not be simulated. Check the token addresses and that the wallet is on PulseChain.'
  }
  return cleanReason(reason)
}

export function liquidityErrorMessage(err: unknown): string {
  const raw =
    err && typeof err === 'object' && ('shortMessage' in err || 'reason' in err)
      ? revertReason(err)
      : err instanceof Error
        ? err.message
        : 'Transaction failed'
  return explainLiquidityRevert(raw)
}

function cleanReason(reason: string): string {
  return reason.replace(/^execution reverted:?\s*/i, '').trim()
}
