/**
 * Legacy 50/50 fee settlement helpers (burn planning labels + optional separate transfers).
 *
 * PulseChain exact-input swaps use BagSwapFeeRouter when `VITE_FEE_ROUTER` is set
 * (one transaction). The Swap UI no longer calls `settleProtocolFee` before LI.FI
 * or legacy venue swaps — that path could take the fee even if the swap failed.
 * `settleProtocolFee` remains for scripts/tests or a future atomic aggregator path.
 * The burn half is a real on-chain movement:
 *   - fee token is YBAC → ERC-20 transfer to `YBAC_BURN_ADDRESS`
 *   - otherwise on PulseChain → best-venue swap with router `to` = burn address
 *     (YBAC is minted into the dead wallet in that same tx)
 *   - no route / not PulseChain / swap would revert → that half goes to treasury
 *
 * User-rejected wallet prompts are rethrown so we do not send a surprise
 * extra treasury tx. Simulation failures fall back to treasury and do not
 * brick the main swap.
 */
import { CurrencyAmount } from '@uniswap/sdk-core'
import type { PublicClient } from 'viem'
import { ERC20_ABI, ROUTER_ABI } from '@/config/abis'
import { YBAC_BURN_ADDRESS, isYbacToken, splitFeeShares } from '@/config/fees'
import { YBAC, listedToToken, type ListedToken } from '@/config/tokens'
import { quotePulseVenues, type PulseQuote } from '@/lib/quotes'
import { simulateWrite } from '@/lib/simulate'
import { buildSwapCall } from '@/lib/swap'

export type BurnPlan =
  | { kind: 'direct-burn' }
  | { kind: 'buy-and-burn'; quote: PulseQuote }
  | { kind: 'treasury-fallback'; reason: string }

export type FeeSplitResult = {
  burned: boolean
  fallback: boolean
  warning: string | null
}

export function isUserRejected(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err ?? '')
  const lower = text.toLowerCase()
  return (
    lower.includes('user rejected') ||
    lower.includes('user denied') ||
    lower.includes('rejected the request') ||
    lower.includes('denied transaction') ||
    lower.includes('request rejected')
  )
}

export async function planYbacBurn(args: {
  client: PublicClient
  chainId: number
  token: ListedToken
  burnAmount: bigint
}): Promise<BurnPlan> {
  if (args.burnAmount === 0n) {
    return { kind: 'treasury-fallback', reason: 'Burn half rounded to zero; full fee to treasury.' }
  }
  if (isYbacToken(args.token)) return { kind: 'direct-burn' }
  if (args.chainId !== 369) {
    return {
      kind: 'treasury-fallback',
      reason: 'YBAC buy-and-burn is PulseChain-only; this chain sends the burn half to treasury.'
    }
  }
  const currency = listedToToken(args.token)
  const amount = CurrencyAmount.fromRawAmount(currency, args.burnAmount.toString())
  try {
    const { best } = await quotePulseVenues(args.client, amount, YBAC, true)
    if (!best) {
      return {
        kind: 'treasury-fallback',
        reason: 'No YBAC pool/route on PulseX, 9inch, or SparkSwap; burn half sent to treasury.'
      }
    }
    return { kind: 'buy-and-burn', quote: best }
  } catch {
    return {
      kind: 'treasury-fallback',
      reason: 'Could not quote YBAC buy-and-burn; burn half sent to treasury.'
    }
  }
}

export function burnPlanLabel(plan: BurnPlan | null, hasFee: boolean, atomic = false): string | null {
  if (!hasFee) return null
  if (!plan) return null
  if (plan.kind === 'direct-burn') {
    return atomic
      ? 'Fee token is YBAC — half burns to the dead address inside this swap.'
      : 'Fee token is YBAC — half burns directly to the dead address.'
  }
  if (plan.kind === 'buy-and-burn') {
    return atomic
      ? `Burn half swaps to YBAC via ${plan.quote.venue.name} inside this swap (sent to the dead address).`
      : `Burn half swaps to YBAC via ${plan.quote.venue.name} (router sends to dead address).`
  }
  return atomic ? `${plan.reason} The full fee still goes to treasury inside this swap.` : plan.reason
}

type WalletFns = {
  sendNative: (to: `0x${string}`, value: bigint) => Promise<`0x${string}`>
  transferToken: (token: `0x${string}`, to: `0x${string}`, amount: bigint) => Promise<`0x${string}`>
  writeSwap: (router: `0x${string}`, call: ReturnType<typeof buildSwapCall>) => Promise<`0x${string}`>
  ensureAllowance: (token: `0x${string}`, spender: `0x${string}`, amount: bigint) => Promise<void>
  wait: (hash: `0x${string}`) => Promise<void>
}

async function payTo(
  token: ListedToken,
  to: `0x${string}`,
  amount: bigint,
  wallet: WalletFns,
  client: PublicClient,
  account: `0x${string}`
): Promise<`0x${string}`> {
  if (token.isNative) {
    const hash = await wallet.sendNative(to, amount)
    await wallet.wait(hash)
    return hash
  }
  const sim = await simulateWrite(client, {
    account,
    address: token.address as `0x${string}`,
    abi: ERC20_ABI,
    functionName: 'transfer',
    args: [to, amount]
  })
  if (!sim.ok) throw new Error(`Fee transfer would revert: ${sim.reason}`)
  const hash = await wallet.transferToken(token.address as `0x${string}`, to, amount)
  await wallet.wait(hash)
  return hash
}

export async function settleProtocolFee(args: {
  client: PublicClient
  chainId: number
  account: `0x${string}`
  token: ListedToken
  feeAmount: bigint
  treasury: `0x${string}`
  slippageBips: number
  deadlineMinutes: number
  wallet: WalletFns
  onStatus: (message: string) => void
  record: (hash: `0x${string}`, summary: string) => void
}): Promise<FeeSplitResult> {
  const { treasuryAmount, burnAmount } = splitFeeShares(args.feeAmount)
  if (args.feeAmount === 0n) return { burned: false, fallback: false, warning: null }

  args.onStatus('Planning YBAC buy-and-burn…')
  const plan = await planYbacBurn({
    client: args.client,
    chainId: args.chainId,
    token: args.token,
    burnAmount
  })

  if (plan.kind === 'treasury-fallback' || burnAmount === 0n) {
    args.onStatus('Sending BagSwap fee to treasury…')
    const hash = await payTo(args.token, args.treasury, args.feeAmount, args.wallet, args.client, args.account)
    args.record(hash, `BagSwap fee ${plan.kind === 'treasury-fallback' ? '(no YBAC burn route) ' : ''}→ treasury`)
    return { burned: false, fallback: true, warning: plan.kind === 'treasury-fallback' ? plan.reason : null }
  }

  args.onStatus('Sending 50% BagSwap fee to treasury…')
  const treasuryHash = await payTo(
    args.token,
    args.treasury,
    treasuryAmount,
    args.wallet,
    args.client,
    args.account
  )
  args.record(treasuryHash, 'BagSwap fee 50% → treasury')

  if (plan.kind === 'direct-burn') {
    args.onStatus('Burning 50% YBAC to dead address…')
    const hash = await payTo(args.token, YBAC_BURN_ADDRESS, burnAmount, args.wallet, args.client, args.account)
    args.record(hash, `BagSwap fee 50% YBAC burn → ${YBAC_BURN_ADDRESS}`)
    return { burned: true, fallback: false, warning: null }
  }

  try {
    args.onStatus(`Buying YBAC to burn via ${plan.quote.venue.name}…`)
    const call = buildSwapCall(plan.quote.trade, args.slippageBips, YBAC_BURN_ADDRESS, args.deadlineMinutes)
    if (!args.token.isNative) {
      await args.wallet.ensureAllowance(
        args.token.address as `0x${string}`,
        plan.quote.venue.router,
        burnAmount
      )
    }
    const sim = await simulateWrite(args.client, {
      account: args.account,
      address: plan.quote.venue.router,
      abi: ROUTER_ABI,
      functionName: call.methodName,
      args: call.args,
      value: BigInt(call.value)
    })
    if (!sim.ok) throw new Error(`YBAC burn swap would revert: ${sim.reason}`)
    const hash = await args.wallet.writeSwap(plan.quote.venue.router, call)
    await args.wallet.wait(hash)
    args.record(hash, `BagSwap fee 50% buy & burn YBAC via ${plan.quote.venue.name} → ${YBAC_BURN_ADDRESS}`)
    return { burned: true, fallback: false, warning: null }
  } catch (err) {
    if (isUserRejected(err)) throw err
    const reason = err instanceof Error ? err.message : 'YBAC burn swap failed'
    args.onStatus('YBAC burn skipped — sending that half to treasury…')
    const hash = await payTo(args.token, args.treasury, burnAmount, args.wallet, args.client, args.account)
    args.record(hash, `BagSwap fee burn fallback → treasury (${reason})`)
    return {
      burned: false,
      fallback: true,
      warning: `YBAC buy-and-burn failed (${reason}). That half went to treasury so the swap can continue.`
    }
  }
}
