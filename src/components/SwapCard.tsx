import { Percent, TradeType } from '@uniswap/sdk-core'
import { useEffect, useMemo, useState } from 'react'
import { getAddress, maxUint256 } from 'viem'
import { useAccount, usePublicClient, useSendTransaction, useWriteContract } from 'wagmi'
import { ERC20_ABI, ROUTER_ABI, WETH9_ABI } from '@/config/abis'
import { FEE_ROUTER_ABI, getFeeRouterAddress, pulseAtomicFeeEnabled } from '@/config/feeRouter'
import {
  FEE_SKIMMER_ABI,
  getFeeSkimmerAddress,
  lifiAtomicFeeEnabled,
  LIFI_DIAMOND
} from '@/config/feeSkimmer'
import { WPLS_ADDRESS } from '@/config/chain'
import { getFeeConfig, splitFee, splitFeeShares, feePolicyLabel, feePolicyLabelTreasury } from '@/config/fees'
import { explorerTxUrl, getNetwork } from '@/config/networks'
import { isNativeListed, listedToToken, type ListedToken } from '@/config/tokens'
import { useSettings } from '@/hooks/useSettings'
import { useCurrencyBalance } from '@/hooks/useTokenBalance'
import { useSwapTrade } from '@/hooks/useSwapTrade'
import { useUsdPrices } from '@/hooks/useUsdPrices'
import { formatAmount, formatPercent, formatRawAmount, formatUsd, parseTypedAmount } from '@/lib/format'
import { priceImpactWarning, type BagTrade, type PulseQuote } from '@/lib/quotes'
import { buildSwapCall, deadlineTimestamp, wrapKind } from '@/lib/swap'
import { fetchLiFiQuote, lifiTokenAddress, type LiFiQuote } from '@/lib/lifi'
import { useLiFiQuote } from '@/hooks/useLiFiQuote'
import { useEnsureNetwork } from '@/hooks/useEnsureNetwork'
import { simulateWrite, revertReason } from '@/lib/simulate'
import { burnPlanLabel, planYbacBurn, type BurnPlan } from '@/lib/feeSplit'
import {
  assertFeeRouterMatches,
  burnOrderFields,
  feeFallbackWarning,
  minimumOut,
  tradePath,
  type FeeRouterOrder
} from '@/lib/atomicFeeSwap'
import { recordLocalTx } from '@/lib/txLog'
import { parseBurnReceipt, type BurnReceipt } from '@/lib/burnReceipt'
import { buildSwapShareUrl } from '@/lib/swapLink'
import { watchListedToken } from '@/lib/watchAsset'
import { pricingAddress } from '@/lib/prices'
import { decimalStringToBigInt, quotientToBigInt, swapSideFiatLabel, swapSideRaw } from '@/lib/swapFiat'
import { assertNoTransferTax, transferTaxHintFromRevert } from '@/lib/transferTax'
import { BurnReceiptShare } from './BurnReceiptShare'
import { ConfirmModal } from './ConfirmModal'
import { CurrencyField } from './CurrencyField'
import { LimitForm } from './LimitForm'
import { OpenOrders } from './OpenOrders'
import { SettingsMenu } from './SettingsMenu'
import { TokenModal } from './TokenModal'
import { TxStatus } from './TxStatus'

export function SwapCard({
  chainId,
  tokens,
  input,
  output,
  typed,
  field,
  onInput,
  onOutput,
  onTyped,
  onField,
  onQuote
}: {
  chainId: number
  tokens: ListedToken[]
  input: ListedToken
  output: ListedToken
  typed: string
  field: 'INPUT' | 'OUTPUT'
  onInput: (token: ListedToken) => void
  onOutput: (token: ListedToken) => void
  onTyped: (value: string) => void
  onField: (field: 'INPUT' | 'OUTPUT') => void
  onQuote?: (state: {
    lifi: LiFiQuote | null
    loading: boolean
    error: string | null
    pulse?: PulseQuote
    alternatives?: PulseQuote[]
  }) => void
}) {
  const network = getNetwork(chainId)
  const fee = getFeeConfig()
  const pulseAtomic = fee.enabled && pulseAtomicFeeEnabled(chainId) && network.swapBackend === 'pulsex-v2'
  const feeSkimmer = getFeeSkimmerAddress(chainId)
  const lifiAtomic = fee.enabled && network.swapBackend === 'lifi' && lifiAtomicFeeEnabled(chainId)
  const atomicFee = pulseAtomic || lifiAtomic
  const { address, isConnected, connector } = useAccount()
  const { walletChainId } = useEnsureNetwork()
  const client = usePublicClient({ chainId })
  const { writeContractAsync, isPending } = useWriteContract()
  const { sendTransactionAsync } = useSendTransaction()
  const { slippageBips, deadlineMinutes, unlimitedApproval } = useSettings()
  const [mode, setMode] = useState<'market' | 'limit'>('market')
  const [picking, setPicking] = useState<'INPUT' | 'OUTPUT' | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [typedConfirm, setTypedConfirm] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null)
  const [feeWarning, setFeeWarning] = useState<string | null>(null)
  const [burnReceipt, setBurnReceipt] = useState<{ tx: `0x${string}`; receipt: BurnReceipt } | null>(null)
  const [burnPlan, setBurnPlan] = useState<BurnPlan | null>(null)
  const [shareStatus, setShareStatus] = useState<string | null>(null)
  const [addTokenStatus, setAddTokenStatus] = useState<'idle' | 'adding' | 'added' | 'rejected' | 'unsupported'>('idle')
  const [offerAddToken, setOfferAddToken] = useState(false)

  const inputCurrency = useMemo(() => listedToToken(input), [input])
  const outputCurrency = useMemo(() => listedToToken(output), [output])
  const wrap = network.wrappedNative ? wrapKind(inputCurrency, outputCurrency) : null
  const inputBalance = useCurrencyBalance(inputCurrency, chainId)
  const outputBalance = useCurrencyBalance(outputCurrency, chainId)
  const usdPrices = useUsdPrices(chainId, [input, output], true)
  const wrappedNative = network.wrappedNative?.toLowerCase() ?? null

  const rawIn = parseTypedAmount(typed, field === 'INPUT' ? input.decimals : output.decimals) ?? 0n
  // Only skim a fee when an atomic on-chain helper collects it in the same swap tx
  // (BagSwapFeeRouter on Pulse, BagSwapFeeSkimmer on LI.FI chains). Missing addresses
  // fail-closed / waive the fee so it cannot stick if the swap fails (audit H1).
  const { feeAmount, netAmount } =
    fee.enabled && field === 'INPUT' && !wrap && atomicFee
      ? splitFee(rawIn, fee.bps)
      : { feeAmount: 0n, netAmount: rawIn }
  const { treasuryAmount, burnAmount } = pulseAtomic
    ? splitFeeShares(feeAmount)
    : { treasuryAmount: feeAmount, burnAmount: 0n }
  const quoteTyped =
    field === 'INPUT' && feeAmount > 0n ? formatRawAmount(netAmount, input.decimals).replace(/,/g, '') : typed

  useEffect(() => {
    if (atomicFee && field === 'OUTPUT') onField('INPUT')
  }, [atomicFee, field, onField])

  const { trade, quote: pulseQuote, alternatives, loading: pulseLoading, error: pulseError } = useSwapTrade(
    chainId === 369 && network.swapBackend === 'pulsex-v2' ? inputCurrency : undefined,
    chainId === 369 && network.swapBackend === 'pulsex-v2' ? outputCurrency : undefined,
    chainId === 369 ? quoteTyped : undefined,
    field,
    369
  )

  const {
    quote: lifi,
    loading: lifiLoading,
    error: lifiError
  } = useLiFiQuote({
    enabled: network.swapBackend === 'lifi' && field === 'INPUT' && netAmount > 0n && !wrap,
    chainId,
    input,
    output,
    fromAmount: netAmount,
    // Skimmer path: quote as if the skimmer spends net; user receives via toAddress.
    fromAddress: lifiAtomic && feeSkimmer ? feeSkimmer : address,
    toAddress: lifiAtomic && feeSkimmer && address ? address : undefined,
    slippageBips
  })

  useEffect(() => {
    onQuote?.({
      lifi,
      loading: lifiLoading || pulseLoading,
      error: lifiError || pulseError,
      pulse: pulseQuote,
      alternatives
    })
  }, [lifi, lifiLoading, lifiError, pulseLoading, pulseError, pulseQuote, alternatives, onQuote])

  useEffect(() => {
    if (!fee.enabled || feeAmount === 0n || wrap || !client || !pulseAtomic) {
      setBurnPlan(null)
      return
    }
    let cancelled = false
    void planYbacBurn({ client, chainId, token: input, burnAmount }).then((plan) => {
      if (!cancelled) setBurnPlan(plan)
    })
    return () => {
      cancelled = true
    }
  }, [burnAmount, chainId, client, fee.enabled, feeAmount, input, wrap, pulseAtomic])

  const loading = pulseLoading || lifiLoading
  const shownInput = field === 'INPUT' ? typed : trade ? formatAmount(trade.inputAmount) : wrap && typed ? typed : ''
  const shownOutput = field === 'OUTPUT' ? typed : trade ? formatAmount(trade.outputAmount) : lifi ? formatRawAmount(BigInt(lifi.estimate.toAmount), output.decimals) : wrap && typed ? typed : ''
  const pricesLoading = usdPrices.isLoading
  const fiatFor = (token: ListedToken, raw: bigint | null) => {
    const key = pricingAddress(token, wrappedNative)
    const priceUsd = key ? usdPrices.data?.quotes.get(key)?.usd : null
    return swapSideFiatLabel(raw, token.decimals, priceUsd ?? null, pricesLoading, formatUsd)
  }
  const payFiat = fiatFor(
    input,
    swapSideRaw({
      field,
      side: 'pay',
      typed,
      inputDecimals: input.decimals,
      outputDecimals: output.decimals,
      wrap: Boolean(wrap),
      tradeInputRaw: quotientToBigInt(trade?.inputAmount)
    })
  )
  const receiveFiat = fiatFor(
    output,
    swapSideRaw({
      field,
      side: 'receive',
      typed,
      inputDecimals: input.decimals,
      outputDecimals: output.decimals,
      wrap: Boolean(wrap),
      tradeOutputRaw: quotientToBigInt(trade?.outputAmount),
      lifiOutputRaw: decimalStringToBigInt(lifi?.estimate.toAmount)
    })
  )
  const impact = priceImpactWarning(trade?.priceImpact)
  const needsTypedConfirm = impact === 'blocked' || impact === 'high'

  async function ensureAllowance(tokenAddress: `0x${string}`, spender: `0x${string}`, amount: bigint) {
    if (!address || !client) return
    const allowance = await client.readContract({
      address: tokenAddress,
      abi: ERC20_ABI,
      functionName: 'allowance',
      args: [address, spender]
    })
    if (allowance >= amount) return
    const approveAmount = unlimitedApproval ? maxUint256 : amount
    const sim = await simulateWrite(client, {
      account: address,
      address: tokenAddress,
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [spender, approveAmount]
    })
    if (!sim.ok) throw new Error(`Approve would revert: ${sim.reason}`)
    const hash = await writeContractAsync({
      address: tokenAddress,
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [spender, approveAmount],
      chainId
    })
    await client.waitForTransactionReceipt({ hash })
    recordLocalTx({ hash, kind: 'approve', summary: `Approve ${input.symbol}`, at: Date.now() })
  }

  async function executeWrap() {
    const value = parseTypedAmount(typed, input.decimals)
    const wrapped = network.wrappedNative
    if (!value || !client || !address || !wrapped) return
    if (walletChainId !== chainId) throw new Error(`Switch wallet to ${network.name} (${network.id}) first.`)
    const hash =
      wrap === 'wrap'
        ? await writeContractAsync({
            address: wrapped as `0x${string}`,
            abi: WETH9_ABI,
            functionName: 'deposit',
            value,
            chainId
          })
        : await writeContractAsync({
            address: wrapped as `0x${string}`,
            abi: WETH9_ABI,
            functionName: 'withdraw',
            args: [value],
            chainId
          })
    await client.waitForTransactionReceipt({ hash })
    setTxHash(hash)
    recordLocalTx({
      hash,
      kind: 'wrap',
      summary: wrap === 'wrap' ? `Wrap ${input.symbol}` : `Unwrap ${input.symbol}`,
      at: Date.now()
    })
  }

  async function executeAtomicFeeSwap(current: BagTrade, venueRouter: `0x${string}`, feeRouter: `0x${string}`) {
    if (!address || !client || !fee.recipient) return
    if (current.tradeType !== TradeType.EXACT_INPUT) {
      throw new Error('Refresh the quote and try again.')
    }
    const gross = parseTypedAmount(typed, input.decimals)
    if (!gross || gross !== rawIn) throw new Error('Quote is stale. Refresh the price and try again.')
    const quotedNet = BigInt(current.inputAmount.quotient.toString())
    if (quotedNet !== netAmount) throw new Error('Quote is stale. Refresh the price and try again.')

    const path = tradePath(current)
    if (path.length < 2 || path.length > 4) throw new Error('Route is too long for the fee router.')
    if (input.isNative && getAddress(path[0]) !== getAddress(WPLS_ADDRESS)) throw new Error('Route is missing WPLS.')
    if (output.isNative && getAddress(path[path.length - 1]) !== getAddress(WPLS_ADDRESS)) {
      throw new Error('Route is missing WPLS.')
    }

    const burn = burnOrderFields(burnPlan, burnAmount, slippageBips)
    const staleBurn = burnPlan?.kind === 'buy-and-burn' && burn.burnRouter === '0x0000000000000000000000000000000000000000'
    setStatus('Checking fee router…')
    await assertFeeRouterMatches({
      client,
      feeRouter,
      fee,
      gross,
      netAmount,
      venueRouter,
      burnRouter: burn.burnRouter
    })

    setStatus('Checking token transfer rules…')
    await assertNoTransferTax({ client, account: address, token: input })
    await assertNoTransferTax({ client, account: address, token: output })

    if (!input.isNative) {
      setStatus('Checking allowance…')
      await ensureAllowance(input.address as `0x${string}`, feeRouter, gross)
    }

    const order: FeeRouterOrder = {
      router: venueRouter,
      amountIn: gross,
      amountOutMin: minimumOut(current, slippageBips),
      path,
      to: address,
      deadline: deadlineTimestamp(deadlineMinutes),
      burnRouter: burn.burnRouter,
      burnPath: burn.burnPath,
      burnAmountOutMin: burn.burnAmountOutMin
    }
    const functionName = input.isNative
      ? 'swapExactETHForTokens'
      : output.isNative
        ? 'swapExactTokensForETH'
        : 'swapExactTokensForTokens'
    const value = input.isNative ? gross : 0n
    const sim = await simulateWrite(client, {
      account: address,
      address: feeRouter,
      abi: FEE_ROUTER_ABI,
      functionName,
      args: [order],
      value
    })
    if (!sim.ok) throw new Error(`Swap simulation reverted: ${sim.reason}`)
    setStatus('Confirm swap in wallet…')
    const hash = await writeContractAsync({
      address: feeRouter,
      abi: FEE_ROUTER_ABI,
      functionName,
      args: [order],
      value,
      chainId: 369
    } as never)
    setTxHash(hash)
    const receipt = await client.waitForTransactionReceipt({ hash })
    const parsedBurn = parseBurnReceipt(receipt, feeRouter)
    setBurnReceipt(parsedBurn ? { tx: hash, receipt: parsedBurn } : null)
    if (staleBurn) {
      setFeeWarning('Burn quote was stale, so the full fee went to treasury inside this swap.')
    } else {
      setFeeWarning(feeFallbackWarning(receipt, feeRouter, burnPlan?.kind === 'buy-and-burn' || burnPlan?.kind === 'direct-burn'))
    }
    recordLocalTx({
      hash,
      kind: 'swap',
      summary: `Swap ${input.symbol} → ${output.symbol} via ${pulseQuote?.venue.name ?? 'venue'} (fee included)`,
      at: Date.now()
    })
  }

  async function executePulseSwap(current: BagTrade) {
    if (!address || !client) return
    if (walletChainId !== chainId) throw new Error(`Switch wallet to ${network.name} (${network.id}) first.`)
    const venue = pulseQuote?.venue
    if (!venue) throw new Error('No verified venue selected for this route.')
    setStatus('Checking token transfer rules…')
    await assertNoTransferTax({ client, account: address, token: input })
    await assertNoTransferTax({ client, account: address, token: output })
    const feeRouter = getFeeRouterAddress()
    if (current.tradeType === TradeType.EXACT_INPUT && feeAmount > 0n && feeRouter && chainId === 369) {
      await executeAtomicFeeSwap(current, venue.router, feeRouter)
      return
    }
    const call = buildSwapCall(current, slippageBips, address, deadlineMinutes)
    const amountIn = BigInt(current.maximumAmountIn(new Percent(slippageBips, 10_000)).quotient.toString())
    // No separate fee settlement here — feeAmount is only non-zero on the atomic path above.
    if (!input.isNative) {
      setStatus('Checking allowance…')
      await ensureAllowance(input.address as `0x${string}`, venue.router, amountIn)
    }
    const sim = await simulateWrite(client, {
      account: address,
      address: venue.router,
      abi: ROUTER_ABI,
      functionName: call.methodName,
      args: call.args,
      value: BigInt(call.value)
    })
    if (!sim.ok) throw new Error(`Swap simulation reverted: ${sim.reason}`)
    setStatus('Confirm swap in wallet…')
    const hash = await writeContractAsync({
      address: venue.router,
      abi: ROUTER_ABI,
      functionName: call.methodName as 'swapExactETHForTokens',
      args: call.args as never,
      value: BigInt(call.value),
      chainId: 369
    } as never)
    setTxHash(hash)
    await client.waitForTransactionReceipt({ hash })
    recordLocalTx({ hash, kind: 'swap', summary: `Swap ${input.symbol} → ${output.symbol} via ${venue.name}`, at: Date.now() })
  }

  async function executeLifi() {
    if (!address || !client) return
    if (walletChainId !== chainId) throw new Error(`Switch wallet to ${network.name} (${network.id}) first.`)
    setStatus('Checking token transfer rules…')
    await assertNoTransferTax({ client, account: address, token: input })
    await assertNoTransferTax({ client, account: address, token: output })

    const skimmer = feeSkimmer
    const useSkimmer = lifiAtomic && skimmer !== null && feeAmount > 0n

    setStatus('Refreshing aggregator quote…')
    const route = await fetchLiFiQuote({
      chainId,
      fromToken: lifiTokenAddress(input),
      toToken: lifiTokenAddress(output),
      fromAmount: netAmount.toString(),
      fromAddress: useSkimmer ? skimmer : address,
      toAddress: useSkimmer ? address : undefined,
      slippageBips
    })
    if (!route.transactionRequest) throw new Error('Aggregator returned no transaction to sign.')

    if (!useSkimmer || !skimmer) {
      // No skimmer configured — waive BagSwap fee (audit H1: never fee-before-swap).
      const spender = route.estimate.approvalAddress as `0x${string}` | undefined
      if (!input.isNative && spender) {
        setStatus('Checking allowance…')
        await ensureAllowance(input.address as `0x${string}`, spender, netAmount)
      }
      try {
        await client.call({
          account: address,
          to: route.transactionRequest.to,
          data: route.transactionRequest.data,
          value: BigInt(route.transactionRequest.value || '0')
        })
      } catch (err) {
        throw new Error(`Swap simulation reverted: ${revertReason(err)}`)
      }
      setStatus('Confirm swap in wallet…')
      const hash = await sendTransactionAsync({
        to: route.transactionRequest.to,
        data: route.transactionRequest.data,
        value: BigInt(route.transactionRequest.value || '0'),
        chainId
      })
      setTxHash(hash)
      await client.waitForTransactionReceipt({ hash })
      recordLocalTx({ hash, kind: 'swap', summary: `Aggregator swap ${input.symbol} → ${output.symbol}`, at: Date.now() })
      return
    }

    const target = getAddress(route.transactionRequest.to)
    const approvalAddress = route.estimate.approvalAddress
      ? getAddress(route.estimate.approvalAddress)
      : target
    setStatus('Checking fee skimmer…')
    const [onFeeBps, onTreasury, onPaused, targetOk] = await client.multicall({
      allowFailure: false,
      contracts: [
        { address: skimmer, abi: FEE_SKIMMER_ABI, functionName: 'feeBps' },
        { address: skimmer, abi: FEE_SKIMMER_ABI, functionName: 'treasury' },
        { address: skimmer, abi: FEE_SKIMMER_ABI, functionName: 'paused' },
        { address: skimmer, abi: FEE_SKIMMER_ABI, functionName: 'allowedTarget', args: [target] }
      ]
    })
    if (Number(onFeeBps) !== fee.bps) throw new Error('Fee skimmer rate does not match this build.')
    if (!fee.recipient || getAddress(onTreasury) !== getAddress(fee.recipient)) {
      throw new Error('Fee skimmer treasury does not match this build.')
    }
    if (onPaused) throw new Error('BagSwap fee skimmer is paused.')
    if (!targetOk) {
      throw new Error(
        `LI.FI call target ${target} is not allowlisted on the fee skimmer (expected LI.FI Diamond ${LIFI_DIAMOND}).`
      )
    }
    const preview = await client.readContract({
      address: skimmer,
      abi: FEE_SKIMMER_ABI,
      functionName: 'previewFee',
      args: [rawIn]
    })
    const previewFeeAmt = preview[0]
    const previewNet = preview[1]
    if (previewFeeAmt !== feeAmount || previewNet !== netAmount) {
      throw new Error('Fee skimmer split does not match the quote. Refresh and try again.')
    }

    const callValue = BigInt(route.transactionRequest.value || '0')
    let hash: `0x${string}`
    if (input.isNative) {
      if (callValue !== netAmount) {
        throw new Error('LI.FI native value does not match the net amount after fee.')
      }
      const sim = await simulateWrite(client, {
        account: address,
        address: skimmer,
        abi: FEE_SKIMMER_ABI,
        functionName: 'executeNative',
        args: [rawIn, target, route.transactionRequest.data],
        value: rawIn
      })
      if (!sim.ok) throw new Error(`Swap simulation reverted: ${sim.reason}`)
      setStatus('Confirm swap in wallet…')
      hash = await writeContractAsync({
        address: skimmer,
        abi: FEE_SKIMMER_ABI,
        functionName: 'executeNative',
        args: [rawIn, target, route.transactionRequest.data],
        value: rawIn,
        chainId
      } as never)
    } else {
      if (callValue !== 0n) {
        throw new Error('Unexpected native value on an ERC-20 LI.FI route through the fee skimmer.')
      }
      setStatus('Checking allowance…')
      await ensureAllowance(input.address as `0x${string}`, skimmer, rawIn)
      const sim = await simulateWrite(client, {
        account: address,
        address: skimmer,
        abi: FEE_SKIMMER_ABI,
        functionName: 'executeTokens',
        args: [
          input.address as `0x${string}`,
          rawIn,
          approvalAddress,
          target,
          route.transactionRequest.data,
          0n
        ],
        value: 0n
      })
      if (!sim.ok) throw new Error(`Swap simulation reverted: ${sim.reason}`)
      setStatus('Confirm swap in wallet…')
      hash = await writeContractAsync({
        address: skimmer,
        abi: FEE_SKIMMER_ABI,
        functionName: 'executeTokens',
        args: [
          input.address as `0x${string}`,
          rawIn,
          approvalAddress,
          target,
          route.transactionRequest.data,
          0n
        ],
        chainId
      } as never)
    }
    setTxHash(hash)
    await client.waitForTransactionReceipt({ hash })
    recordLocalTx({
      hash,
      kind: 'swap',
      summary: `Aggregator swap ${input.symbol} → ${output.symbol} (fee skimmer)`,
      at: Date.now()
    })
  }

  async function onSubmit() {
    setError(null)
    setStatus(null)
    setTxHash(null)
    setFeeWarning(null)
    setBurnReceipt(null)
    setOfferAddToken(false)
    setAddTokenStatus('idle')
    try {
      if (wrap) {
        await executeWrap()
        setStatus('Wrap submitted.')
        return
      }
      if (needsTypedConfirm && typedConfirm.trim().toUpperCase() !== 'CONFIRM') {
        setConfirming(true)
        return
      }
      setConfirming(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transaction failed')
    }
  }

  async function onConfirm() {
    try {
      if (needsTypedConfirm && typedConfirm.trim().toUpperCase() !== 'CONFIRM') {
        setError('Type CONFIRM to proceed with high price impact.')
        return
      }
      if (network.swapBackend === 'pulsex-v2' && trade) await executePulseSwap(trade)
      else if (network.swapBackend === 'lifi') await executeLifi()
      else throw new Error(`No verified swap backend on ${network.name}.`)
      setConfirming(false)
      setStatus('Swap confirmed.')
      if (!isNativeListed(output)) {
        setOfferAddToken(true)
        setAddTokenStatus('idle')
      }
      inputBalance.refetch()
      outputBalance.refetch()
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Transaction failed'
      setError(transferTaxHintFromRevert(raw) ?? raw)
    }
  }

  const marketRate = trade ? trade.executionPrice.toSignificant(8) : lifi
    ? (
        Number(formatRawAmount(BigInt(lifi.estimate.toAmount), output.decimals).replace(/,/g, '')) /
        Math.max(Number(formatRawAmount(netAmount, input.decimals).replace(/,/g, '')), 1e-18)
      ).toPrecision(8)
    : undefined

  const actionLabel = !isConnected
    ? 'Connect wallet'
    : isConnected && walletChainId != null && walletChainId !== chainId
      ? `Switch to ${network.name}`
      : network.swapBackend === 'none' && !wrap
        ? `Swaps not wired on ${network.name}`
        : wrap === 'wrap'
          ? 'Wrap'
          : wrap === 'unwrap'
            ? 'Unwrap'
            : loading
              ? 'Fetching route…'
              : trade || lifi
                ? 'Review swap'
                : typed
                  ? 'No route'
                  : 'Enter an amount'

  async function copyShareLink() {
    const url = buildSwapShareUrl({
      chainId,
      input,
      output,
      network,
      amount: field === 'INPUT' ? typed : undefined,
      origin: typeof window !== 'undefined' ? window.location.origin : undefined
    })
    try {
      await navigator.clipboard.writeText(url)
      setShareStatus('Link copied')
    } catch {
      try {
        window.prompt('Copy this swap link', url)
        setShareStatus('Link ready')
      } catch {
        setShareStatus('Could not copy')
      }
    }
    window.setTimeout(() => setShareStatus(null), 2000)
  }

  async function addOutputToWallet() {
    if (isNativeListed(output) || addTokenStatus === 'adding' || addTokenStatus === 'added') return
    setAddTokenStatus('adding')
    try {
      const provider = await connector?.getProvider?.()
      if (!provider || typeof provider !== 'object' || !('request' in provider)) {
        setAddTokenStatus('unsupported')
        return
      }
      const request = (provider as { request: (args: { method: string; params?: unknown }) => Promise<unknown> }).request
      const result = await watchListedToken(request, output)
      setAddTokenStatus(result === 'added' ? 'added' : result === 'unsupported' ? 'unsupported' : 'rejected')
      if (result === 'rejected' || result === 'unsupported') {
        // Soft failure — do not re-prompt automatically.
        window.setTimeout(() => setOfferAddToken(false), 2500)
      }
    } catch {
      setAddTokenStatus('unsupported')
      window.setTimeout(() => setOfferAddToken(false), 2500)
    }
  }

  const impactLabel =
    impact === 'blocked' || impact === 'high'
      ? 'High price impact'
      : impact === 'medium'
        ? 'Elevated price impact'
        : impact === 'low'
          ? 'Notable price impact'
          : null

  const canSwap = Boolean(wrap || (network.swapBackend !== 'none' && (trade || lifi)))
  const wrongNetwork = Boolean(isConnected && walletChainId != null && walletChainId !== chainId)
  const disabled = !isConnected || isPending || wrongNetwork || (!wrap && (!canSwap || loading))

  return (
    <section className="card-kraft swap-card">
      <header>
        <div>
          <h1>Swap</h1>
          <p>
            {network.name} · chain {network.id} ·{' '}
            {network.swapBackend === 'pulsex-v2'
              ? pulseQuote
                ? `via ${pulseQuote.venue.name}`
                : 'PulseX / 9inch / SparkSwap'
              : network.swapBackend === 'lifi'
                ? 'LI.FI aggregator'
                : 'no swap backend'}
          </p>
        </div>
        <div className="header-actions">
          <button type="button" className="share-btn" onClick={() => void copyShareLink()} title="Copy shareable swap link">
            {shareStatus ?? 'Share link'}
          </button>
          <SettingsMenu />
        </div>
      </header>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'market'} className={mode === 'market' ? 'on' : ''} onClick={() => setMode('market')}>
          Market
        </button>
        <button type="button" role="tab" aria-selected={mode === 'limit'} className={mode === 'limit' ? 'on' : ''} onClick={() => setMode('limit')}>
          Limit
        </button>
      </div>

      {mode === 'limit' && network.limitOrders !== 'switch' ? (
        <p className="warn">
          Limit orders are live on PulseChain via Switch. {network.name} has no BagSwap limit-order backend yet.
        </p>
      ) : null}

      {mode === 'limit' && network.limitOrders === 'switch' ? (
        <>
          <LimitForm tokens={tokens} input={input} output={output} marketRate={marketRate} onInput={onInput} onOutput={onOutput} />
          <OpenOrders tokens={tokens} />
        </>
      ) : null}

      {mode === 'market' ? (
        <>
          <CurrencyField
            label="You pay"
            token={input}
            value={shownInput}
            fiat={payFiat}
            balance={inputBalance.formatted}
            onChange={(value) => {
              onField('INPUT')
              onTyped(value)
            }}
            onPick={() => setPicking('INPUT')}
            onMax={() => {
              onField('INPUT')
              onTyped(inputBalance.formatted)
            }}
          />
          <button
            type="button"
            className="flip"
            onClick={() => {
              onInput(output)
              onOutput(input)
              onField(field === 'INPUT' ? 'OUTPUT' : 'INPUT')
            }}
            aria-label="Switch tokens"
          >
            ↕
          </button>
          <CurrencyField
            label="You receive"
            token={output}
            value={shownOutput}
            fiat={receiveFiat}
            balance={outputBalance.formatted}
            readOnly={atomicFee}
            onChange={
              atomicFee
                ? undefined
                : (value) => {
                    onField('OUTPUT')
                    onTyped(value)
                  }
            }
            onPick={() => setPicking('OUTPUT')}
          />
          <p className="fee-line">
            {fee.enabled && fee.recipient ? (
              <>
                {lifiAtomic ? feePolicyLabelTreasury(fee.bps) : feePolicyLabel(fee.bps)}
                {atomicFee
                  ? ' · included in this swap'
                  : network.swapBackend === 'lifi'
                    ? ' · waived until a fee skimmer address is configured for this chain'
                    : ' · waived until PulseChain fee router is used'}
                {feeAmount > 0n
                  ? lifiAtomic
                    ? ` (${formatRawAmount(treasuryAmount, input.decimals)} ${input.symbol} → treasury)`
                    : ` (${formatRawAmount(treasuryAmount, input.decimals)} ${input.symbol} treasury · ${formatRawAmount(burnAmount, input.decimals)} ${input.symbol} burn)`
                  : ''}
              </>
            ) : (
              fee.warning ?? 'BagSwap fee off for this build'
            )}
          </p>
          {atomicFee && fee.enabled ? (
            <p className="fee-note">
              Included in this swap. One confirmation after any approval — no separate fee transfer. Exact “You receive”
              entry is off while the fee is on so the 0.30% cannot be skipped — edit You pay instead.
            </p>
          ) : null}
          {fee.enabled && fee.recipient && !atomicFee && !wrap ? (
            <p className="fee-note">
              BagSwap does not take a separate fee before aggregator or legacy swaps, so you cannot pay the fee if the
              swap never completes.
            </p>
          ) : null}
          {fee.enabled && fee.recipient && pulseAtomic ? (
            <p className="fee-note">{burnPlanLabel(burnPlan, feeAmount > 0n, true) ?? 'The 0.30% fee is skimmed inside the swap, then the rest is traded.'}</p>
          ) : null}
          {fee.enabled && fee.recipient && lifiAtomic ? (
            <p className="fee-note">
              The 0.30% fee goes entirely to treasury inside this swap (no YBAC burn on LI.FI chains), then the net amount
              is routed through LI.FI.
            </p>
          ) : null}
          {feeWarning ? <p className="fee-note warn-inline">{feeWarning}</p> : null}
          {impactLabel && trade && !wrap ? (
            <p className={`impact-banner ${impact}`}>
              {impactLabel}: {formatPercent(trade.priceImpact)}
              {impact === 'medium'
                ? ' — thin pool / low liquidity caution (≥2%). Review before confirming.'
                : impact === 'high' || impact === 'blocked'
                  ? ' — strong warning (≥5%). Type CONFIRM in the next step to proceed.'
                  : '.'}
            </p>
          ) : null}
          <button type="button" className="swap-go" disabled={disabled} onClick={() => void onSubmit()}>
            {isPending ? 'Check wallet…' : actionLabel}
          </button>
          {pulseError && chainId === 369 && !wrap ? <p className="status">{pulseError}</p> : null}
          {lifiError && network.swapBackend === 'lifi' && !wrap ? <p className="status">{lifiError}</p> : null}
          <TxStatus hash={txHash} chainId={chainId} message={status} error={error} />
          {burnReceipt && burnReceipt.tx === txHash && burnReceipt.receipt.burned ? (
            <BurnReceiptShare tx={burnReceipt.tx} receipt={burnReceipt.receipt} />
          ) : null}
          {txHash ? (
            <p>
              <a href={explorerTxUrl(chainId, txHash)} target="_blank" rel="noopener noreferrer">
                View transaction
              </a>
            </p>
          ) : null}
          {offerAddToken && !isNativeListed(output) ? (
            <button
              type="button"
              className="add-token-btn"
              disabled={addTokenStatus === 'adding' || addTokenStatus === 'added'}
              onClick={() => void addOutputToWallet()}
            >
              {addTokenStatus === 'adding'
                ? 'Check wallet…'
                : addTokenStatus === 'added'
                  ? `${output.symbol} added`
                  : addTokenStatus === 'rejected'
                    ? 'Dismissed'
                    : addTokenStatus === 'unsupported'
                      ? 'Wallet cannot add tokens'
                      : `Add ${output.symbol} to wallet`}
            </button>
          ) : null}
        </>
      ) : null}

      <TokenModal
        open={picking !== null}
        tokens={tokens}
        selected={picking === 'INPUT' ? input : output}
        chainId={chainId}
        onClose={() => setPicking(null)}
        onSelect={(token) => {
          if (picking === 'INPUT') {
            if (token.address === output.address && token.symbol === output.symbol) onOutput(input)
            onInput(token)
          } else {
            if (token.address === input.address && token.symbol === input.symbol) onInput(output)
            onOutput(token)
          }
        }}
      />

      {confirming ? (
        <ConfirmModal
          open={confirming}
          trade={trade}
          pulseQuote={pulseQuote}
          lifi={lifi}
          inputToken={input}
          outputToken={output}
          slippageLabel={`${(slippageBips / 100).toFixed(2)}%`}
          inputOverride={field === 'INPUT' && feeAmount > 0n ? `${shownInput || typed} ${input.symbol}` : undefined}
          feeLabel={
            fee.enabled && fee.recipient
              ? `${lifiAtomic ? feePolicyLabelTreasury(fee.bps) : feePolicyLabel(fee.bps)}${
                  atomicFee ? ' · in this swap' : ''
                }${
                  feeAmount > 0n
                    ? ` (${formatRawAmount(feeAmount, input.decimals)} ${input.symbol})`
                    : ''
                }`
              : 'off'
          }
          feeNote={
            lifiAtomic
              ? '0.30% to treasury inside this swap (no YBAC burn).'
              : burnPlanLabel(burnPlan, feeAmount > 0n, pulseAtomic)
          }
          chainLabel={`${network.name} (${network.id})`}
          needsTypedConfirm={needsTypedConfirm}
          typedConfirm={typedConfirm}
          onTypedConfirm={setTypedConfirm}
          onClose={() => setConfirming(false)}
          onConfirm={() => void onConfirm()}
          pending={isPending}
        />
      ) : null}

      <style>{`
        .swap-card {
          padding: 22px 24px 24px;
          min-width: 0;
          overflow: hidden;
        }
        .swap-card header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 12px;
          flex-wrap: wrap;
        }
        .swap-card header > div:first-child { min-width: 0; flex: 1 1 160px; }
        .swap-card h1 { margin: 0; font-family: var(--font-display); font-size: 40px; line-height: 1.05; }
        .swap-card header p {
          margin: 6px 0 0;
          color: var(--text-muted);
          opacity: 0.75;
          overflow-wrap: anywhere;
        }
        .tabs { display: flex; gap: 6px; margin-bottom: 16px; }
        .tabs button {
          border: 0;
          border-radius: 999px;
          padding: 10px 16px;
          min-height: 40px;
          background: var(--surface-2);
          color: var(--text-muted);
          font-weight: 650;
        }
        .tabs button.on { background: var(--accent); color: var(--on-accent); }
        .flip {
          width: 44px; height: 44px; margin: -8px auto; border-radius: 50%;
          background: var(--surface-2); color: var(--accent); position: relative; z-index: 1;
          border: 1px solid var(--line);
        }
        .swap-go {
          width: 100%; margin-top: 16px; border: 0; border-radius: 16px; padding: 16px;
          min-height: 52px;
          background: var(--accent); color: var(--on-accent); font-size: 18px; font-weight: 700;
        }
        .swap-go:disabled { opacity: 0.55; cursor: not-allowed; }
        .fee-line, .status {
          color: var(--text-muted);
          font-size: 13px;
          line-height: 1.45;
          overflow-wrap: anywhere;
        }
        .fee-note {
          margin: 6px 0 0;
          color: var(--text-dim);
          font-size: 12px;
          line-height: 1.45;
          overflow-wrap: anywhere;
        }
        .warn-inline { color: var(--danger); }
        .warn {
          background: var(--danger-soft);
          padding: 12px;
          border-radius: 12px;
          overflow-wrap: anywhere;
          line-height: 1.45;
        }
        .header-actions {
          display: flex;
          align-items: stretch;
          gap: 8px;
          flex: none;
          flex-wrap: wrap;
          justify-content: flex-end;
        }
        .share-btn {
          border: 1px solid var(--line);
          border-radius: 999px;
          padding: 10px 14px;
          min-height: 40px;
          background: var(--surface-2);
          color: var(--text);
          font-size: 13px;
          font-weight: 650;
          white-space: nowrap;
        }
        .impact-banner {
          margin: 12px 0 0;
          padding: 10px 12px;
          border-radius: 12px;
          font-size: 13px;
          line-height: 1.45;
          background: var(--accent-soft);
          color: var(--text);
          overflow-wrap: anywhere;
        }
        .impact-banner.medium { background: rgba(232, 176, 64, 0.16); }
        .impact-banner.high, .impact-banner.blocked { background: var(--danger-soft); color: var(--danger); }
        .add-token-btn {
          width: 100%; margin-top: 10px; border: 1px solid var(--line); border-radius: 14px; padding: 12px;
          min-height: 48px;
          background: var(--surface-2); color: var(--text); font-weight: 650;
        }
        .add-token-btn:disabled { opacity: 0.65; }
        @media (max-width: 720px) {
          .swap-card { padding: 16px; }
          .swap-card h1 { font-size: 28px; }
          .tabs button { flex: 1; min-height: 44px; padding: 12px 14px; }
          .share-btn, .header-actions .gear { min-height: 44px; }
          .header-actions { width: 100%; }
        }
        @media (max-width: 480px) {
          .swap-card { padding: 14px; }
          .swap-card h1 { font-size: 24px; }
          .header-actions { justify-content: stretch; }
          .share-btn { flex: 1; }
        }
      `}</style>
    </section>
  )
}
