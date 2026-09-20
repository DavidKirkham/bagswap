import { Percent } from '@uniswap/sdk-core'
import { useMemo, useState } from 'react'
import { maxUint256 } from 'viem'
import { useAccount, usePublicClient, useWriteContract } from 'wagmi'
import { ERC20_ABI, ROUTER_ABI, WPLS_ABI } from '@/config/abis'
import { PULSEX_V2, WPLS_ADDRESS } from '@/config/chain'
import { listedToToken, type ListedToken } from '@/config/tokens'
import { useSettings } from '@/hooks/useSettings'
import { useCurrencyBalance } from '@/hooks/useTokenBalance'
import { formatAmount, parseTypedAmount } from '@/lib/format'
import { priceImpactWarning, type BagTrade } from '@/lib/quotes'
import { buildSwapCall, wrapKind } from '@/lib/swap'
import { ConfirmModal } from './ConfirmModal'
import { SettingsMenu } from './SettingsMenu'
import { TokenLogo } from './TokenLogo'
import { TokenModal } from './TokenModal'

export function SwapCard({
  tokens,
  input,
  output,
  typed,
  field,
  trade,
  loading,
  error,
  onInput,
  onOutput,
  onTyped,
  onField
}: {
  tokens: ListedToken[]
  input: ListedToken
  output: ListedToken
  typed: string
  field: 'INPUT' | 'OUTPUT'
  trade?: BagTrade
  loading?: boolean
  error?: string | null
  onInput: (token: ListedToken) => void
  onOutput: (token: ListedToken) => void
  onTyped: (value: string) => void
  onField: (field: 'INPUT' | 'OUTPUT') => void
}) {
  const { address, isConnected } = useAccount()
  const client = usePublicClient()
  const { writeContractAsync, isPending } = useWriteContract()
  const { slippageBips, deadlineMinutes, expertMode } = useSettings()

  const [picking, setPicking] = useState<'INPUT' | 'OUTPUT' | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  const inputCurrency = useMemo(() => listedToToken(input), [input])
  const outputCurrency = useMemo(() => listedToToken(output), [output])
  const wrap = wrapKind(inputCurrency, outputCurrency)
  const inputBalance = useCurrencyBalance(inputCurrency)
  const outputBalance = useCurrencyBalance(outputCurrency)

  const shownInput = field === 'INPUT' ? typed : trade ? formatAmount(trade.inputAmount) : wrap && typed ? typed : ''
  const shownOutput = field === 'OUTPUT' ? typed : trade ? formatAmount(trade.outputAmount) : wrap && typed ? typed : ''

  const impact = priceImpactWarning(trade?.priceImpact)
  const tooHigh = impact === 'blocked' && !expertMode

  async function ensureAllowance(tokenAddress: `0x${string}`, amount: bigint) {
    if (!address || !client) return
    const allowance = await client.readContract({
      address: tokenAddress,
      abi: ERC20_ABI,
      functionName: 'allowance',
      args: [address, PULSEX_V2.router]
    })
    if (allowance >= amount) return
    await writeContractAsync({
      address: tokenAddress,
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [PULSEX_V2.router, maxUint256]
    })
  }

  async function executeWrap() {
    const value = parseTypedAmount(typed, 18)
    if (!value) return
    if (wrap === 'wrap') {
      await writeContractAsync({ address: WPLS_ADDRESS, abi: WPLS_ABI, functionName: 'deposit', value })
    } else {
      await writeContractAsync({ address: WPLS_ADDRESS, abi: WPLS_ABI, functionName: 'withdraw', args: [value] })
    }
  }

  async function executeSwap() {
    if (!trade || !address) return
    const call = buildSwapCall(trade, slippageBips, address, deadlineMinutes)
    const amountIn = BigInt(trade.maximumAmountIn(new Percent(slippageBips, 10_000)).quotient.toString())
    if (!input.isNative) {
      await ensureAllowance(input.address as `0x${string}`, amountIn)
    }
    await writeContractAsync({
      address: PULSEX_V2.router,
      abi: ROUTER_ABI,
      functionName: call.methodName as 'swapExactETHForTokens',
      args: call.args as never,
      value: BigInt(call.value)
    } as never)
  }

  async function onSubmit() {
    try {
      setStatus(null)
      if (wrap) {
        await executeWrap()
        setStatus('Wrap submitted.')
        return
      }
      if (!trade) return
      if (impact === 'high' && !window.confirm('Price impact is high. Continue?')) return
      setConfirming(true)
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Transaction failed')
    }
  }

  async function onConfirm() {
    try {
      await executeSwap()
      setConfirming(false)
      setStatus('Swap submitted. Check your wallet for confirmation.')
      inputBalance.refetch()
      outputBalance.refetch()
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Transaction failed')
    }
  }

  function flip() {
    onInput(output)
    onOutput(input)
    onField(field === 'INPUT' ? 'OUTPUT' : 'INPUT')
  }

  const actionLabel = !isConnected
    ? 'Connect wallet to swap'
    : wrap === 'wrap'
      ? 'Wrap PLS'
      : wrap === 'unwrap'
        ? 'Unwrap WPLS'
        : loading
          ? 'Fetching route…'
          : tooHigh
            ? 'Price impact too high'
            : trade
              ? 'Swap'
              : typed
                ? 'No route'
                : 'Enter an amount'

  const disabled = !isConnected || isPending || (!wrap && (!trade || tooHigh || loading))

  return (
    <section className="card-kraft swap-card">
      <header>
        <div>
          <h1>Swap</h1>
          <p>Trade PulseChain assets through PulseX V2.</p>
        </div>
        <SettingsMenu />
      </header>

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

      <button type="button" className="flip" onClick={flip} aria-label="Switch tokens">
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

      <button type="button" className="swap-go" disabled={disabled} onClick={onSubmit}>
        {isPending ? 'Check wallet…' : actionLabel}
      </button>
      {error && !wrap ? <p className="status">{error}</p> : null}
      {status ? <p className="status">{status}</p> : null}

      <TokenModal
        open={picking !== null}
        tokens={tokens}
        selected={picking === 'INPUT' ? input : output}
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

      {trade ? (
        <ConfirmModal
          open={confirming}
          trade={trade}
          inputToken={input}
          outputToken={output}
          slippageLabel={`${(slippageBips / 100).toFixed(2)}%`}
          onClose={() => setConfirming(false)}
          onConfirm={onConfirm}
          pending={isPending}
        />
      ) : null}

      <style>{`
        .swap-card { padding: 28px; }
        .swap-card header { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
        .swap-card h1 { margin: 0; font-family: var(--font-display); font-size: 40px; }
        .swap-card header p { margin: 6px 0 0; color: var(--kraft-ink); opacity: 0.75; }
        .flip {
          width: 42px;
          height: 42px;
          margin: -8px auto;
          border: 0;
          border-radius: 50%;
          background: var(--bg-espresso);
          color: var(--kraft);
          position: relative;
          z-index: 1;
        }
        .swap-go {
          width: 100%;
          margin-top: 16px;
          border: 0;
          border-radius: 16px;
          padding: 16px;
          background: var(--amber);
          color: var(--ink);
          font-size: 18px;
          font-weight: 700;
        }
        .swap-go:disabled { opacity: 0.55; cursor: not-allowed; }
        .status { color: var(--kraft-ink); font-size: 13px; }
      `}</style>
    </section>
  )
}

function CurrencyField({
  label,
  token,
  value,
  balance,
  onChange,
  onPick,
  onMax
}: {
  label: string
  token: ListedToken
  value: string
  balance: string
  onChange: (value: string) => void
  onPick: () => void
  onMax?: () => void
}) {
  return (
    <div className="field">
      <div className="field-top">
        <span>{label}</span>
        <span>
          Balance {Number(balance).toPrecision(6)}
          {onMax ? (
            <button type="button" onClick={onMax}>
              MAX
            </button>
          ) : null}
        </span>
      </div>
      <div className="field-row">
        <button type="button" className="token-btn" onClick={onPick}>
          <TokenLogo token={token} />
          {token.symbol}
          <span>▾</span>
        </button>
        <input
          inputMode="decimal"
          placeholder="0.0"
          value={value}
          onChange={(event) => onChange(event.target.value.replace(/[^0-9.]/g, ''))}
        />
      </div>
      <style>{`
        .field {
          background: rgba(255,255,255,0.42);
          border-radius: 18px;
          padding: 14px 16px 16px;
        }
        .field-top {
          display: flex;
          justify-content: space-between;
          color: var(--kraft-ink);
          font-size: 13px;
          margin-bottom: 8px;
        }
        .field-top button {
          margin-left: 8px;
          border: 0;
          background: transparent;
          color: var(--amber-pressed);
          font-weight: 700;
        }
        .field-row { display: flex; align-items: center; gap: 10px; }
        .token-btn {
          display: flex;
          align-items: center;
          gap: 8px;
          border: 0;
          background: var(--bg-espresso);
          color: var(--kraft);
          border-radius: 999px;
          padding: 8px 12px;
          font-weight: 700;
        }
        .field input {
          flex: 1;
          border: 0;
          background: transparent;
          text-align: right;
          font-size: 28px;
          min-width: 0;
          color: var(--ink);
        }
      `}</style>
    </div>
  )
}
