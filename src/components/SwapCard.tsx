import { Percent } from '@uniswap/sdk-core'
import { useEffect, useMemo, useState } from 'react'
import { maxUint256 } from 'viem'
import { useAccount, usePublicClient, useSendTransaction, useWriteContract } from 'wagmi'
import { ERC20_ABI, ROUTER_ABI, WPLS_ABI } from '@/config/abis'
import { PULSEX_V2, WPLS_ADDRESS } from '@/config/chain'
import { getFeeConfig, splitFee, feePercentLabel } from '@/config/fees'
import { getNetwork } from '@/config/networks'
import { listedToToken, type ListedToken } from '@/config/tokens'
import { useSettings } from '@/hooks/useSettings'
import { useCurrencyBalance } from '@/hooks/useTokenBalance'
import { useSwapTrade } from '@/hooks/useSwapTrade'
import { formatAmount, formatRawAmount, parseTypedAmount } from '@/lib/format'
import { priceImpactWarning, type BagTrade } from '@/lib/quotes'
import { buildSwapCall, wrapKind } from '@/lib/swap'
import { fetchLiFiQuote, lifiTokenAddress, type LiFiQuote } from '@/lib/lifi'
import { simulateWrite, revertReason } from '@/lib/simulate'
import { recordLocalTx } from '@/lib/txLog'
import { explorerTxUrl } from '@/config/networks'
import { shortenAddress } from '@/lib/currency'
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
  onField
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
}) {
  const network = getNetwork(chainId)
  const fee = getFeeConfig()
  const { address, isConnected } = useAccount()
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
  const [lifi, setLifi] = useState<LiFiQuote | null>(null)
  const [lifiLoading, setLifiLoading] = useState(false)

  const inputCurrency = useMemo(() => listedToToken(input), [input])
  const outputCurrency = useMemo(() => listedToToken(output), [output])
  const wrap = chainId === 369 ? wrapKind(inputCurrency, outputCurrency) : null
  const inputBalance = useCurrencyBalance(inputCurrency, chainId)
  const outputBalance = useCurrencyBalance(outputCurrency, chainId)

  const rawIn = parseTypedAmount(typed, field === 'INPUT' ? input.decimals : output.decimals) ?? 0n
  const { feeAmount, netAmount } = fee.enabled && field === 'INPUT' && !wrap ? splitFee(rawIn, fee.bps) : { feeAmount: 0n, netAmount: rawIn }
  const quoteTyped =
    field === 'INPUT' && feeAmount > 0n ? formatRawAmount(netAmount, input.decimals).replace(/,/g, '') : typed

  const { trade, loading: pulseLoading, error: pulseError } = useSwapTrade(
    chainId === 369 && network.swapBackend === 'pulsex-v2' ? inputCurrency : undefined,
    chainId === 369 && network.swapBackend === 'pulsex-v2' ? outputCurrency : undefined,
    chainId === 369 ? quoteTyped : undefined,
    field
  )

  useEffect(() => {
    if (network.swapBackend !== 'lifi' || field !== 'INPUT' || !address || netAmount === 0n || wrap) {
      setLifi(null)
      return
    }
    let cancelled = false
    setLifiLoading(true)
    fetchLiFiQuote({
      chainId,
      fromToken: lifiTokenAddress(input),
      toToken: lifiTokenAddress(output),
      fromAmount: netAmount.toString(),
      fromAddress: address,
      slippageBips
    })
      .then((quote) => {
        if (!cancelled) {
          setLifi(quote)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLifi(null)
          setError(err instanceof Error ? err.message : 'Quote failed')
        }
      })
      .finally(() => {
        if (!cancelled) setLifiLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [network.swapBackend, field, address, netAmount, wrap, chainId, input, output, slippageBips])

  const loading = pulseLoading || lifiLoading
  const shownInput = field === 'INPUT' ? typed : trade ? formatAmount(trade.inputAmount) : wrap && typed ? typed : ''
  const shownOutput = field === 'OUTPUT' ? typed : trade ? formatAmount(trade.outputAmount) : lifi ? formatRawAmount(BigInt(lifi.estimate.toAmount), output.decimals) : wrap && typed ? typed : ''
  const impact = priceImpactWarning(trade?.priceImpact)
  const needsTypedConfirm = impact === 'blocked' || impact === 'high'

  async function payFee(token: ListedToken, amount: bigint) {
    if (!fee.recipient || amount === 0n || !address || !client) return
    if (token.isNative) {
      const hash = await sendTransactionAsync({ to: fee.recipient, value: amount, chainId })
      await client.waitForTransactionReceipt({ hash })
      recordLocalTx({ hash, kind: 'swap', summary: `BagSwap fee ${feePercentLabel(fee.bps)}`, at: Date.now() })
      return
    }
    const sim = await simulateWrite(client, {
      account: address,
      address: token.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'transfer',
      args: [fee.recipient, amount]
    })
    if (!sim.ok) throw new Error(`Fee transfer would revert: ${sim.reason}`)
    const hash = await writeContractAsync({
      address: token.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'transfer',
      args: [fee.recipient, amount],
      chainId
    })
    await client.waitForTransactionReceipt({ hash })
  }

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
    const value = parseTypedAmount(typed, 18)
    if (!value || !client || !address) return
    const hash =
      wrap === 'wrap'
        ? await writeContractAsync({ address: WPLS_ADDRESS, abi: WPLS_ABI, functionName: 'deposit', value, chainId: 369 })
        : await writeContractAsync({ address: WPLS_ADDRESS, abi: WPLS_ABI, functionName: 'withdraw', args: [value], chainId: 369 })
    await client.waitForTransactionReceipt({ hash })
    setTxHash(hash)
    recordLocalTx({ hash, kind: 'wrap', summary: wrap === 'wrap' ? 'Wrap PLS' : 'Unwrap WPLS', at: Date.now() })
  }

  async function executePulseSwap(current: BagTrade) {
    if (!address || !client) return
    const call = buildSwapCall(current, slippageBips, address, deadlineMinutes)
    const amountIn = BigInt(current.maximumAmountIn(new Percent(slippageBips, 10_000)).quotient.toString())
    if (feeAmount > 0n) {
      setStatus('Sending BagSwap fee…')
      await payFee(input, feeAmount)
    }
    if (!input.isNative) {
      setStatus('Checking allowance…')
      await ensureAllowance(input.address as `0x${string}`, PULSEX_V2.router, amountIn)
    }
    const sim = await simulateWrite(client, {
      account: address,
      address: PULSEX_V2.router,
      abi: ROUTER_ABI,
      functionName: call.methodName,
      args: call.args,
      value: BigInt(call.value)
    })
    if (!sim.ok) throw new Error(`Swap simulation reverted: ${sim.reason}`)
    setStatus('Confirm swap in wallet…')
    const hash = await writeContractAsync({
      address: PULSEX_V2.router,
      abi: ROUTER_ABI,
      functionName: call.methodName as 'swapExactETHForTokens',
      args: call.args as never,
      value: BigInt(call.value),
      chainId: 369
    } as never)
    setTxHash(hash)
    await client.waitForTransactionReceipt({ hash })
    recordLocalTx({ hash, kind: 'swap', summary: `Swap ${input.symbol} → ${output.symbol}`, at: Date.now() })
  }

  async function executeLifi() {
    if (!lifi?.transactionRequest || !address || !client) return
    if (feeAmount > 0n) {
      setStatus('Sending BagSwap fee…')
      await payFee(input, feeAmount)
    }
    const spender = lifi.estimate.approvalAddress as `0x${string}` | undefined
    if (!input.isNative && spender) {
      setStatus('Checking allowance…')
      await ensureAllowance(input.address as `0x${string}`, spender, netAmount)
    }
    try {
      await client.call({
        account: address,
        to: lifi.transactionRequest.to,
        data: lifi.transactionRequest.data,
        value: BigInt(lifi.transactionRequest.value || '0')
      })
    } catch (err) {
      throw new Error(`Swap simulation reverted: ${revertReason(err)}`)
    }
    setStatus('Confirm swap in wallet…')
    const hash = await sendTransactionAsync({
      to: lifi.transactionRequest.to,
      data: lifi.transactionRequest.data,
      value: BigInt(lifi.transactionRequest.value || '0'),
      chainId
    })
    setTxHash(hash)
    await client.waitForTransactionReceipt({ hash })
    recordLocalTx({ hash, kind: 'swap', summary: `Aggregator swap ${input.symbol} → ${output.symbol}`, at: Date.now() })
  }

  async function onSubmit() {
    setError(null)
    setStatus(null)
    setTxHash(null)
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
      inputBalance.refetch()
      outputBalance.refetch()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transaction failed')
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
    : network.swapBackend === 'none'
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

  const canSwap = network.swapBackend !== 'none' && (wrap || trade || lifi)
  const disabled = !isConnected || isPending || (!wrap && (!canSwap || loading))

  return (
    <section className="card-kraft swap-card">
      <header>
        <div>
          <h1>Swap</h1>
          <p>
            {network.name} · chain {network.id} ·{' '}
            {network.swapBackend === 'pulsex-v2' ? 'PulseX V2' : network.swapBackend === 'lifi' ? 'LI.FI aggregator' : 'no swap backend'}
          </p>
        </div>
        <SettingsMenu />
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
            balance={outputBalance.formatted}
            onChange={(value) => {
              onField('OUTPUT')
              onTyped(value)
            }}
            onPick={() => setPicking('OUTPUT')}
          />
          <p className="fee-line">
            {fee.enabled && fee.recipient ? (
              <>
                BagSwap fee: {feePercentLabel(fee.bps)} → {shortenAddress(fee.recipient)}
                {feeAmount > 0n ? ` (${formatRawAmount(feeAmount, input.decimals)} ${input.symbol})` : ''}
              </>
            ) : (
              fee.warning ?? 'BagSwap fee off for this build'
            )}
          </p>
          <button type="button" className="swap-go" disabled={disabled} onClick={() => void onSubmit()}>
            {isPending ? 'Check wallet…' : actionLabel}
          </button>
          {pulseError && chainId === 369 && !wrap ? <p className="status">{pulseError}</p> : null}
          <TxStatus hash={txHash} message={status} error={error} />
          {txHash ? (
            <p>
              <a href={explorerTxUrl(chainId, txHash)} target="_blank" rel="noopener noreferrer">
                View transaction
              </a>
            </p>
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
          lifi={lifi}
          inputToken={input}
          outputToken={output}
          slippageLabel={`${(slippageBips / 100).toFixed(2)}%`}
          feeLabel={
            fee.enabled && fee.recipient
              ? `${feePercentLabel(fee.bps)} → ${shortenAddress(fee.recipient)} (${formatRawAmount(feeAmount, input.decimals)} ${input.symbol})`
              : 'off'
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
        .swap-card header { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 12px; }
        .swap-card h1 { margin: 0; font-family: var(--font-display); font-size: 40px; }
        .swap-card header p { margin: 6px 0 0; color: var(--kraft-ink); opacity: 0.75; }
        .tabs { display: flex; gap: 6px; margin-bottom: 16px; }
        .tabs button { border: 0; border-radius: 999px; padding: 8px 14px; background: rgba(26,18,12,0.08); }
        .tabs button.on { background: var(--bg-espresso); color: var(--kraft); }
        .flip {
          width: 42px; height: 42px; margin: -8px auto; border: 0; border-radius: 50%;
          background: var(--bg-espresso); color: var(--kraft); position: relative; z-index: 1;
        }
        .swap-go {
          width: 100%; margin-top: 16px; border: 0; border-radius: 16px; padding: 16px;
          background: var(--amber); color: var(--ink); font-size: 18px; font-weight: 700;
        }
        .swap-go:disabled { opacity: 0.55; cursor: not-allowed; }
        .fee-line, .status { color: var(--kraft-ink); font-size: 13px; }
        .warn { background: var(--danger-soft); padding: 12px; border-radius: 12px; }
      `}</style>
    </section>
  )
}
