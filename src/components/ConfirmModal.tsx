import type { CurrencyAmount, Currency } from '@uniswap/sdk-core'
import type { ListedToken } from '@/config/tokens'
import { formatAmount, formatPercent } from '@/lib/format'
import { routeLabel, type BagTrade } from '@/lib/quotes'
import { TokenLogo } from './TokenLogo'

export function ConfirmModal({
  open,
  trade,
  inputToken,
  outputToken,
  slippageLabel,
  onClose,
  onConfirm,
  pending
}: {
  open: boolean
  trade: BagTrade
  inputToken: ListedToken
  outputToken: ListedToken
  slippageLabel: string
  onClose: () => void
  onConfirm: () => void
  pending?: boolean
}) {
  if (!open) return null
  const inAmount = trade.inputAmount as CurrencyAmount<Currency>
  const outAmount = trade.outputAmount as CurrencyAmount<Currency>

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal card-kraft" onClick={(event) => event.stopPropagation()}>
        <h2>Confirm swap</h2>
        <div className="legs">
          <div>
            <TokenLogo token={inputToken} />
            <strong>
              {formatAmount(inAmount)} {inputToken.symbol}
            </strong>
          </div>
          <span>↓</span>
          <div>
            <TokenLogo token={outputToken} />
            <strong>
              {formatAmount(outAmount)} {outputToken.symbol}
            </strong>
          </div>
        </div>
        <ul>
          <li>
            <span>Route</span>
            <b>{routeLabel(trade)}</b>
          </li>
          <li>
            <span>Price impact</span>
            <b>{formatPercent(trade.priceImpact)}</b>
          </li>
          <li>
            <span>Slippage</span>
            <b>{slippageLabel}</b>
          </li>
        </ul>
        <button type="button" className="go" onClick={onConfirm} disabled={pending}>
          {pending ? 'Confirm in wallet…' : 'Confirm swap'}
        </button>
        <button type="button" className="close" onClick={onClose}>
          Cancel
        </button>
      </div>
      <style>{`
        .modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(9, 7, 5, 0.72);
          display: grid;
          place-items: center;
          z-index: 50;
        }
        .modal { width: min(420px, calc(100% - 32px)); padding: 22px; }
        .modal h2 { margin: 0 0 16px; font-family: var(--font-display); }
        .legs { display: grid; gap: 8px; margin-bottom: 16px; }
        .legs div { display: flex; gap: 10px; align-items: center; }
        ul { list-style: none; padding: 0; margin: 0 0 16px; display: grid; gap: 8px; }
        li { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; }
        .go, .close {
          width: 100%;
          border: 0;
          border-radius: 14px;
          padding: 12px;
          margin-top: 8px;
        }
        .go { background: var(--amber); font-weight: 700; }
        .close { background: transparent; }
      `}</style>
    </div>
  )
}
