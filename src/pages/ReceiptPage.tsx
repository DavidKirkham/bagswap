import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { usePublicClient } from 'wagmi'
import { BurnReceiptShare } from '@/components/BurnReceiptShare'
import { getFeeRouterAddress } from '@/config/feeRouter'
import {
  BAGSWAP_FEE_ROUTER,
  PULSECHAIN_CHAIN_ID,
  normalizeTxHash,
  parseBurnReceipt,
  pulseScanTxUrl,
  shortHex,
  type BurnReceipt
} from '@/lib/burnReceipt'

type State =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'missing' }
  | { kind: 'not-bagswap' }
  | { kind: 'ok'; receipt: BurnReceipt }

/** /receipt/:tx — anonymous burn receipt for a BagSwap swap (no wallet shown). */
export function ReceiptPage() {
  const params = useParams()
  const tx = normalizeTxHash(params.tx)
  const client = usePublicClient({ chainId: PULSECHAIN_CHAIN_ID })
  const [state, setState] = useState<State>(() => (tx ? { kind: 'loading' } : { kind: 'invalid' }))

  useEffect(() => {
    if (!tx) {
      setState({ kind: 'invalid' })
      return
    }
    if (!client) return
    let cancelled = false
    setState({ kind: 'loading' })
    client
      .getTransactionReceipt({ hash: tx })
      .then((raw) => {
        if (cancelled) return
        const parsed = parseBurnReceipt(raw, getFeeRouterAddress() ?? BAGSWAP_FEE_ROUTER)
        setState(parsed ? { kind: 'ok', receipt: parsed } : { kind: 'not-bagswap' })
      })
      .catch(() => {
        if (!cancelled) setState({ kind: 'missing' })
      })
    return () => {
      cancelled = true
    }
  }, [tx, client])

  return (
    <section className="card-kraft receipt-page">
      <header>
        <h1>Swap receipt</h1>
        {tx ? <p className="receipt-dim">Tx {shortHex(tx, 10, 8)}</p> : null}
      </header>

      {state.kind === 'loading' ? <p className="receipt-dim">Loading the transaction from PulseChain…</p> : null}
      {state.kind === 'invalid' ? <p className="receipt-dim">That is not a valid transaction hash.</p> : null}
      {state.kind === 'missing' ? (
        <p className="receipt-dim">This transaction was not found on PulseChain yet. If you just swapped, try again in a few seconds.</p>
      ) : null}
      {state.kind === 'not-bagswap' ? <p className="receipt-dim">This transaction is not a BagSwap swap.</p> : null}

      {state.kind === 'ok' && state.receipt.burned && tx ? <BurnReceiptShare tx={tx} receipt={state.receipt} /> : null}
      {state.kind === 'ok' && !state.receipt.burned ? (
        <div className="receipt-plain">
          <p className="receipt-plain-title">✓ Swap confirmed</p>
          <p className="receipt-dim">
            {state.receipt.inSymbol} → {state.receipt.outSymbol} on BagSwap
          </p>
        </div>
      ) : null}

      <p className="receipt-links">
        {tx && state.kind !== 'invalid' ? (
          <a href={pulseScanTxUrl(tx)} target="_blank" rel="noopener noreferrer">
            View on PulseScan
          </a>
        ) : null}
        <Link to="/swap">Swap on BagSwap</Link>
      </p>

      <style>{`
        .receipt-page { padding: 22px 24px 24px; min-width: 0; overflow: hidden; max-width: 760px; margin: 0 auto; width: 100%; }
        .receipt-page header { margin-bottom: 8px; }
        .receipt-page h1 { margin: 0; font-family: var(--font-display); font-size: 40px; line-height: 1.05; }
        .receipt-dim { margin: 6px 0 0; color: var(--text-muted); font-size: 14px; overflow-wrap: anywhere; }
        .receipt-plain { margin-top: 12px; padding: 14px; border-radius: 16px; background: var(--surface-2); border: 1px solid var(--line); }
        .receipt-plain-title { margin: 0; font-weight: 650; }
        .receipt-links { display: flex; gap: 16px; flex-wrap: wrap; margin: 16px 0 0; }
        .receipt-links a { color: var(--accent); font-weight: 650; min-height: 40px; display: inline-flex; align-items: center; }
      `}</style>
    </section>
  )
}
