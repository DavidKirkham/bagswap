import type { ListedToken } from '@/config/tokens'
import { TokenLogo } from './TokenLogo'

export function CurrencyField({
  label,
  token,
  value,
  balance,
  balanceLoading,
  balancePlaceholder,
  fiat,
  onChange,
  onPick,
  onMax,
  readOnly
}: {
  label: string
  token: ListedToken
  value: string
  balance?: string
  balanceLoading?: boolean
  balancePlaceholder?: string
  /** Estimated USD for this amount. Omit to hide the row. "—" means unpriced. */
  fiat?: string
  onChange?: (value: string) => void
  onPick: () => void
  onMax?: () => void
  readOnly?: boolean
}) {
  const balanceText = balanceLoading ? '…' : balance != null ? Number(balance).toPrecision(6) : balancePlaceholder

  return (
    <div className="field">
      <div className="field-top">
        <span>{label}</span>
        {balanceText != null ? (
          <span className={balanceLoading ? 'bal-loading' : undefined} aria-live="polite" aria-busy={balanceLoading || undefined}>
            Balance {balanceText}
            {!balanceLoading && balance != null && onMax ? (
              <button type="button" onClick={onMax}>
                MAX
              </button>
            ) : null}
          </span>
        ) : (
          <span />
        )}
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
          readOnly={readOnly}
          onChange={(event) => onChange?.(event.target.value.replace(/[^0-9.]/g, ''))}
        />
      </div>
      {fiat != null ? (
        <p
          className="field-fiat"
          aria-live="polite"
          aria-label={fiat === '—' ? 'USD value unavailable' : fiat === '…' ? 'Estimating USD value' : undefined}
        >
          {fiat}
        </p>
      ) : null}
      <style>{`
        .field {
          background: var(--surface-2);
          border: 1px solid var(--line);
          border-radius: 18px;
          padding: 14px 16px 16px;
          min-width: 0;
        }
        .field-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          color: var(--text-muted);
          font-size: 13px;
          margin-bottom: 8px;
          flex-wrap: wrap;
        }
        .field-top > span { min-width: 0; }
        .field-top button {
          margin-left: 8px;
          border: 0;
          background: transparent;
          color: var(--accent-strong);
          font-weight: 700;
          min-height: 32px;
          padding: 4px 6px;
        }
        .field-top .bal-loading {
          color: var(--text-dim);
          animation: bal-pulse 1.15s ease-in-out infinite;
        }
        @keyframes bal-pulse {
          0%, 100% { opacity: 0.4; }
          50% { opacity: 1; }
        }
        .field-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
        .token-btn {
          display: flex;
          align-items: center;
          gap: 8px;
          border: 0;
          background: var(--surface-3);
          color: var(--text);
          border-radius: 999px;
          padding: 10px 12px;
          min-height: 44px;
          font-weight: 700;
          flex: none;
          max-width: 48%;
        }
        .field input {
          flex: 1;
          border: 0;
          background: transparent;
          text-align: right;
          font-size: 28px;
          min-width: 0;
          color: var(--text);
          min-height: 44px;
        }
        .field input:read-only { opacity: 0.85; }
        .field-fiat {
          margin: 6px 0 0;
          text-align: right;
          color: var(--text-muted);
          font-size: 13px;
          line-height: 1.2;
          font-variant-numeric: tabular-nums;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        @media (max-width: 480px) {
          .field { padding: 12px; }
          .field input { font-size: 22px; }
          .token-btn { max-width: 52%; padding: 10px; }
        }
      `}</style>
    </div>
  )
}
