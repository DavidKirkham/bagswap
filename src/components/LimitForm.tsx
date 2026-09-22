import { useMemo, useState } from 'react'
import { useAccount, usePublicClient, useSignTypedData, useWriteContract } from 'wagmi'
import { parseEventLogs } from 'viem'
import { ERC20_ABI } from '@/config/abis'
import { getFeeConfig } from '@/config/fees'
import { PLS_FLOW_ABI, ZERO_ADDRESS, LIMIT_ORDER_EIP712_TYPES } from '@/config/switch'
import { WPLS_ADDRESS } from '@/config/chain'
import { listedToToken, type ListedToken } from '@/config/tokens'
import { useCurrencyBalance } from '@/hooks/useTokenBalance'
import { useSwitchLimitConfig } from '@/hooks/useSwitchLimit'
import { formatRawAmount, minOutFromLimitPrice, parseTypedAmount } from '@/lib/format'
import { submitLimitOrder } from '@/lib/switchApi'
import { recordLocalTx } from '@/lib/txLog'
import { explorerTxUrl as pulseTxUrl } from '@/lib/currency'
import { CurrencyField } from './CurrencyField'
import { TokenModal } from './TokenModal'
import { TxStatus } from './TxStatus'

const EXPIRY_PRESETS = [
  { id: '1d', label: '1 day', seconds: 86400 },
  { id: '1w', label: '1 week', seconds: 86400 * 7 },
  { id: '1m', label: '1 month', seconds: 86400 * 30 },
  { id: 'custom', label: 'Custom', seconds: 0 }
] as const

export function LimitForm({
  tokens,
  input,
  output,
  marketRate,
  onInput,
  onOutput
}: {
  tokens: ListedToken[]
  input: ListedToken
  output: ListedToken
  marketRate?: string
  onInput: (token: ListedToken) => void
  onOutput: (token: ListedToken) => void
}) {
  const { address, isConnected } = useAccount()
  const client = usePublicClient()
  const { writeContractAsync, isPending } = useWriteContract()
  const { signTypedDataAsync } = useSignTypedData()
  const fee = getFeeConfig()
  const configQuery = useSwitchLimitConfig()
  const live = configQuery.data

  const [sell, setSell] = useState('')
  const [price, setPrice] = useState('')
  const [expiry, setExpiry] = useState<(typeof EXPIRY_PRESETS)[number]['id']>('1d')
  const [customHours, setCustomHours] = useState('24')
  const [picking, setPicking] = useState<'INPUT' | 'OUTPUT' | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null)

  const inputCurrency = useMemo(() => listedToToken(input), [input])
  const sellBal = useCurrencyBalance(inputCurrency, 369)
  const amountIn = parseTypedAmount(sell, input.decimals) ?? 0n
  const minOut = price && amountIn > 0n ? minOutFromLimitPrice(amountIn, price, input.decimals, output.decimals) : 0n
  const buyDisplay = minOut ? formatRawAmount(minOut, output.decimals) : ''

  const deadline = useMemo(() => {
    if (expiry === 'custom') {
      const hours = Number(customHours)
      if (!Number.isFinite(hours) || hours <= 0) return 0
      return Math.floor(Date.now() / 1000) + Math.round(hours * 3600)
    }
    const preset = EXPIRY_PRESETS.find((item) => item.id === expiry)
    return Math.floor(Date.now() / 1000) + (preset?.seconds ?? 86400)
  }, [expiry, customHours])

  const nativeIn = Boolean(input.isNative)
  const marketNum = marketRate ? Number(marketRate) : NaN
  const limitNum = Number(price)
  const vsMarket =
    Number.isFinite(marketNum) && marketNum > 0 && Number.isFinite(limitNum) && limitNum > 0
      ? limitNum / marketNum - 1
      : null

  async function place() {
    setError(null)
    setStatus(null)
    setTxHash(null)
    if (!address || !live) {
      setError('Connect a wallet on PulseChain and wait for live Switch config.')
      return
    }
    if (!amountIn || !minOut) {
      setError('Enter a sell amount and limit price.')
      return
    }
    if (input.address === output.address && input.isNative === output.isNative) {
      setError('Choose two different tokens.')
      return
    }
    try {
      setStatus('Preparing order…')
      const tokenOut = output.isNative ? WPLS_ADDRESS : (output.address as `0x${string}`)
      const unwrapOutput = Boolean(output.isNative)
      const partner = fee.recipient ?? ZERO_ADDRESS

      if (nativeIn) {
        setStatus('Confirm native PLS limit order in your wallet…')
        const hash = await writeContractAsync({
          address: live.plsFlowContract,
          abi: PLS_FLOW_ABI,
          functionName: 'createOrder',
          args: [tokenOut, minOut, BigInt(deadline), false, unwrapOutput, partner, address],
          value: amountIn
        })
        setTxHash(hash)
        setStatus('Waiting for confirmation…')
        const receipt = await client!.waitForTransactionReceipt({ hash })
        const logs = parseEventLogs({ abi: PLS_FLOW_ABI, logs: receipt.logs, eventName: 'PLSOrderCreated' })
        const nonce = logs[0]?.args.nonce
        recordLocalTx({
          hash,
          kind: 'limit',
          summary: `Limit ${input.symbol} → ${output.symbol}`,
          at: Date.now()
        })
        setStatus(
          `Native PLS limit order submitted on-chain${nonce != null ? ` (nonce ${nonce})` : ''}. Switch operators fill when the PulseX/aggregator price reaches your limit.`
        )
        return
      }

      const tokenIn = input.address as `0x${string}`
      const spender = live.limitOrderContract
      const allowance = await client!.readContract({
        address: tokenIn,
        abi: ERC20_ABI,
        functionName: 'allowance',
        args: [address, spender]
      })
      if (allowance < amountIn) {
        setStatus('Approve Switch Limit Order to pull tokens if filled…')
        const hash = await writeContractAsync({
          address: tokenIn,
          abi: ERC20_ABI,
          functionName: 'approve',
          args: [spender, amountIn]
        })
        setTxHash(hash)
        await client!.waitForTransactionReceipt({ hash })
      }

      const nonce = Date.now()
      const order = {
        maker: address,
        tokenIn,
        tokenOut,
        amountIn,
        minAmountOut: minOut,
        deadline: BigInt(deadline),
        nonce: BigInt(nonce),
        feeOnOutput: false,
        recipient: address,
        unwrapOutput,
        partnerAddress: partner
      }
      setStatus('Sign the EIP-712 limit order (gasless)…')
      const signature = await signTypedDataAsync({
        domain: {
          name: live.eip712Domain.name,
          version: live.eip712Domain.version,
          chainId: 369,
          verifyingContract: live.limitOrderContract
        },
        types: LIMIT_ORDER_EIP712_TYPES,
        primaryType: 'LimitOrder',
        message: order
      })
      setStatus('Submitting signed order to Switch…')
      const result = await submitLimitOrder({
        maker: address,
        tokenIn,
        tokenOut,
        amountIn: amountIn.toString(),
        minAmountOut: minOut.toString(),
        deadline,
        nonce,
        feeOnOutput: false,
        recipient: address,
        unwrapOutput,
        partnerAddress: partner,
        limitOrderContract: live.limitOrderContract,
        signature
      })
      if ('error' in result) {
        setError(result.error)
        setStatus(null)
        return
      }
      setStatus(`Order ${result.order.status} · nonce ${result.order.nonce}. Tokens stay in your wallet until a Switch operator fills it.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Limit order failed')
      setStatus(null)
    }
  }

  return (
    <div className="limit-form">
      <CurrencyField
        label="You sell (if filled)"
        token={input}
        value={sell}
        balance={sellBal.formatted}
        onChange={setSell}
        onPick={() => setPicking('INPUT')}
        onMax={() => setSell(sellBal.formatted)}
      />
      <button
        type="button"
        className="flip"
        onClick={() => {
          onInput(output)
          onOutput(input)
        }}
        aria-label="Switch tokens"
      >
        ↕
      </button>
      <label className="price-field">
        Limit price
        <div>
          <input
            inputMode="decimal"
            placeholder={marketRate || '0.0'}
            value={price}
            onChange={(event) => setPrice(event.target.value.replace(/[^0-9.]/g, ''))}
          />
          <span>
            {output.symbol} per 1 {input.symbol}
          </span>
        </div>
        {marketRate ? (
          <button type="button" className="linkish" onClick={() => setPrice(marketRate)}>
            Use market {marketRate}
          </button>
        ) : null}
      </label>
      <CurrencyField label="You receive if filled (minimum)" token={output} value={buyDisplay} onPick={() => setPicking('OUTPUT')} readOnly />

      <div className="expiry">
        {EXPIRY_PRESETS.map((item) => (
          <button key={item.id} type="button" className={expiry === item.id ? 'on' : ''} onClick={() => setExpiry(item.id)}>
            {item.label}
          </button>
        ))}
        {expiry === 'custom' ? (
          <label>
            Hours
            <input value={customHours} onChange={(event) => setCustomHours(event.target.value.replace(/[^0-9.]/g, ''))} />
          </label>
        ) : null}
      </div>

      <dl className="summary">
        <div>
          <dt>Rate if filled</dt>
          <dd>
            1 {input.symbol} = {price || '—'} {output.symbol}
          </dd>
        </div>
        <div>
          <dt>You pay if filled</dt>
          <dd>
            {sell || '0'} {input.symbol}
            {nativeIn ? ' (escrowed in SwitchPLSFlow)' : ' (pulled from wallet on fill)'}
          </dd>
        </div>
        <div>
          <dt>You receive if filled</dt>
          <dd>
            ≥ {buyDisplay || '0'} {output.symbol}
          </dd>
        </div>
        <div>
          <dt>Expiry</dt>
          <dd>{deadline ? new Date(deadline * 1000).toLocaleString() : '—'}</dd>
        </div>
        <div>
          <dt>Fillers</dt>
          <dd>Switch operators via SwitchLimitOrder (not a local keeper)</dd>
        </div>
      </dl>

      {vsMarket != null && vsMarket > 0.02 ? (
        <p className="warn">
          Limit is {(vsMarket * 100).toFixed(1)}% above the current market. The order waits and may never fill if price does not
          reach this level before expiry.
        </p>
      ) : null}
      {vsMarket != null && vsMarket < -0.005 ? (
        <p className="warn">
          Limit is worse than the current market — it may fill immediately if an operator can profit.
        </p>
      ) : null}
      <p className="warn muted">
        ERC-20 orders are EIP-712 signatures posted to Switch (`quote.switch.win`). Cancel is on-chain `invalidateNonce`. Native
        PLS orders escrow value in SwitchPLSFlow. BagSwap&apos;s 0.30% input skim on market swaps is split 50% YBAC
        buy-and-burn / 50% treasury; limit fills are executed by Switch (partnerAddress is the BagSwap treasury when
        configured).
      </p>

      <button type="button" className="swap-go" disabled={!isConnected || isPending || !amountIn || !minOut} onClick={() => void place()}>
        {!isConnected ? 'Connect wallet' : isPending ? 'Check wallet…' : nativeIn ? 'Place PLS limit order' : 'Sign & submit limit order'}
      </button>
      <TxStatus hash={txHash} chainId={369} message={status} error={error} />
      {txHash ? (
        <p className="tiny">
          <a href={pulseTxUrl(txHash)} target="_blank" rel="noopener noreferrer">
            PulseScan
          </a>
        </p>
      ) : null}

      <TokenModal
        open={picking !== null}
        tokens={tokens}
        selected={picking === 'INPUT' ? input : output}
        chainId={369}
        onClose={() => setPicking(null)}
        onSelect={(token) => {
          if (picking === 'INPUT') onInput(token)
          else onOutput(token)
        }}
      />
      <style>{`
        .limit-form { display: grid; gap: 10px; }
        .flip {
          width: 42px; height: 42px; margin: -8px auto; border: 0; border-radius: 50%;
          background: var(--surface-2); color: var(--accent); border: 1px solid var(--line);
        }
        .price-field, .expiry label { display: grid; gap: 6px; color: var(--text-muted); font-size: 13px; }
        .price-field div { display: flex; align-items: center; gap: 8px; background: var(--surface-2); border: 1px solid var(--line); border-radius: 16px; padding: 10px 12px; }
        .price-field input, .expiry input { border: 0; background: transparent; font-size: 22px; flex: 1; min-width: 0; color: var(--text); }
        .linkish { border: 0; background: transparent; color: var(--accent); font-weight: 700; text-align: left; }
        .expiry { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
        .expiry button, .swap-go {
          border: 0; border-radius: 999px; padding: 8px 12px; background: var(--surface-2); color: var(--text-muted);
        }
        .expiry button.on { background: var(--accent); color: var(--on-accent); }
        .swap-go { width: 100%; margin-top: 8px; border-radius: 16px; padding: 16px; background: var(--accent); color: var(--on-accent); font-size: 18px; font-weight: 700; }
        .swap-go:disabled { opacity: 0.55; }
        .summary { display: grid; gap: 8px; margin: 8px 0; }
        .summary div { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; }
        .warn { background: var(--danger-soft); color: var(--text); border-radius: 12px; padding: 10px 12px; font-size: 13px; }
        .warn.muted { background: var(--surface-2); }
        .tiny { font-size: 12px; }
      `}</style>
    </div>
  )
}
