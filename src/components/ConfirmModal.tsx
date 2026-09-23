import type { CurrencyAmount, Currency } from '@uniswap/sdk-core'
import type { ListedToken } from '@/config/tokens'
import { formatAmount, formatPercent, formatRawAmount } from '@/lib/format'
import { priceImpactWarning, routeLabel, type BagTrade, type PulseQuote } from '@/lib/quotes'
import { lifiRouteLabel, type LiFiQuote } from '@/lib/lifi'
import { TokenLogo } from './TokenLogo'

export function ConfirmModal({
  open,
  trade,
  pulseQuote,
  lifi,
  inputToken,
  outputToken,
  slippageLabel,
  inputOverride,
  feeLabel,
  feeNote,
  chainLabel,
  needsTypedConfirm,
  typedConfirm,
  onTypedConfirm,
  onClose,
  onConfirm,
  pending
}: {
  open: boolean
  trade?: BagTrade
  pulseQuote?: PulseQuote
  lifi?: LiFiQuote | null
  inputToken: ListedToken
  outputToken: ListedToken
  slippageLabel: string
  inputOverride?: string
  feeLabel: string
  feeNote?: string | null
  chainLabel: string
  needsTypedConfirm?: boolean
  typedConfirm?: string
  onTypedConfirm?: (value: string) => void
  onClose: () => void
  onConfirm: () => void
  pending?: boolean
}) {
  if (!open) return null
  const inAmount = trade ? formatAmount(trade.inputAmount as CurrencyAmount<Currency>) : undefined
  const impactLevel = priceImpactWarning(trade?.priceImpact)
  const outAmount = trade
    ? formatAmount(trade.outputAmount as CurrencyAmount<Currency>)
    : lifi
      ? formatRawAmount(BigInt(lifi.estimate.toAmount), outputToken.decimals)
      : '—'

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal card-kraft" onClick={(event) => event.stopPropagation()}>
        <h2>Confirm swap</h2>
        <p className="chain">{chainLabel}</p>
        <div className="legs">
          <div>
            <TokenLogo token={inputToken} />
            <strong>
              {inputOverride ?? `${inAmount ?? 'typed in'} ${inputToken.symbol}`}
            </strong>
          </div>
          <span>↓</span>
          <div>
            <TokenLogo token={outputToken} />
            <strong>
              {outAmount} {outputToken.symbol}
            </strong>
          </div>
        </div>
        <ul>
          <li>
            <span>Route</span>
            <b>{trade ? routeLabel(trade, pulseQuote?.venue) : lifi ? lifiRouteLabel(lifi) : '—'}</b>
          </li>
          {trade ? (
            <li className={impactLevel === 'high' || impactLevel === 'blocked' ? 'impact-hot' : impactLevel === 'medium' ? 'impact-warm' : ''}>
              <span>Price impact</span>
              <b>{formatPercent(trade.priceImpact)}</b>
            </li>
          ) : null}
          {trade && (impactLevel === 'medium' || impactLevel === 'high' || impactLevel === 'blocked') ? (
            <li className="impact-note">
              <span>Liquidity</span>
              <b>
                {impactLevel === 'medium'
                  ? 'Caution: estimated impact ≥2%. Thin pool possible.'
                  : 'Strong warning: estimated impact ≥5%. Acknowledge below to continue.'}
              </b>
            </li>
          ) : null}
          <li>
            <span>Slippage</span>
            <b>{slippageLabel}</b>
          </li>
          <li>
            <span>BagSwap fee</span>
            <b>{feeLabel}</b>
          </li>
          {feeNote ? (
            <li className="fee-note">
              <span>Fee split</span>
              <b>{feeNote}</b>
            </li>
          ) : null}
          <li>
            <span>Deadline</span>
            <b>enforced on-chain / quote</b>
          </li>
        </ul>
        {needsTypedConfirm ? (
          <label className="type-confirm">
            High price impact. Type CONFIRM
            <input value={typedConfirm} onChange={(event) => onTypedConfirm?.(event.target.value)} />
          </label>
        ) : null}
        <button type="button" className="go" onClick={onConfirm} disabled={pending}>
          {pending ? 'Confirm in wallet…' : 'Confirm swap'}
        </button>
        <button type="button" className="close" onClick={onClose}>
          Cancel
        </button>
      </div>
      <style>{`
        .modal-backdrop {
          position: fixed; inset: 0; background: rgba(8, 14, 24, 0.78);
          display: grid; place-items: center; z-index: 50;
        }
        .modal { width: min(420px, calc(100% - 32px)); padding: 22px; }
        .modal h2 { margin: 0 0 8px; font-family: var(--font-display); }
        .chain { margin: 0 0 12px; color: var(--text-muted); font-size: 13px; }
        .legs { display: grid; gap: 8px; margin-bottom: 16px; }
        .legs div { display: flex; gap: 10px; align-items: center; }
        ul { list-style: none; padding: 0; margin: 0 0 16px; display: grid; gap: 8px; }
        li { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; }
        li.fee-note { color: var(--text-muted); font-size: 12px; align-items: flex-start; }
        li.fee-note b { font-weight: 500; text-align: right; }
        li.impact-warm b { color: #c48a12; }
        li.impact-hot b { color: var(--danger); }
        li.impact-note { color: var(--text-muted); font-size: 12px; align-items: flex-start; }
        li.impact-note b { font-weight: 500; text-align: right; }
        .type-confirm { display: grid; gap: 6px; font-size: 13px; margin-bottom: 8px; }
        .type-confirm input { border: 1px solid var(--line); border-radius: 10px; padding: 8px; background: var(--surface-2); color: var(--text); }
        .go, .close { width: 100%; border: 0; border-radius: 14px; padding: 12px; margin-top: 8px; }
        .go { background: var(--accent); color: var(--on-accent); font-weight: 700; }
        .close { background: transparent; color: var(--text-muted); }
      `}</style>
    </div>
  )
}
