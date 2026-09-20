import { useMemo, useState } from 'react'
import { isAddress } from 'viem'
import type { ListedToken } from '@/config/tokens'
import { currencyKey } from '@/config/tokens'
import { useImportedToken } from '@/hooks/useTokenList'
import { TokenLogo } from './TokenLogo'

export function TokenModal({
  open,
  tokens,
  selected,
  onClose,
  onSelect
}: {
  open: boolean
  tokens: ListedToken[]
  selected?: ListedToken
  onClose: () => void
  onSelect: (token: ListedToken) => void
}) {
  const [query, setQuery] = useState('')
  const { token: imported, loading } = useImportedToken(query)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return tokens
    return tokens.filter(
      (token) =>
        token.symbol.toLowerCase().includes(q) ||
        token.name.toLowerCase().includes(q) ||
        token.address.toLowerCase() === q
    )
  }, [tokens, query])

  if (!open) return null

  const showImport = isAddress(query) && imported && !tokens.some((t) => currencyKey(t) === currencyKey(imported))

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal card-kraft" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
        <header>
          <h2>Select a token</h2>
          <button type="button" className="ghost" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search name or paste address"
        />
        <div className="token-list">
          {showImport && imported ? (
            <button
              type="button"
              className="token-row"
              onClick={() => {
                onSelect(imported)
                onClose()
              }}
            >
              <TokenLogo token={imported} />
              <div>
                <strong>{imported.symbol}</strong>
                <span>{imported.name} · imported</span>
              </div>
            </button>
          ) : null}
          {filtered.map((token) => (
            <button
              type="button"
              key={currencyKey(token)}
              className="token-row"
              disabled={selected && currencyKey(selected) === currencyKey(token)}
              onClick={() => {
                onSelect(token)
                onClose()
              }}
            >
              <TokenLogo token={token} />
              <div>
                <strong>{token.symbol}</strong>
                <span>{token.name}</span>
              </div>
            </button>
          ))}
          {filtered.length === 0 && !showImport && !loading ? <p className="empty">No tokens match that search.</p> : null}
        </div>
      </div>
      <style>{`
        .modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(9, 7, 5, 0.72);
          display: grid;
          place-items: center;
          padding: 24px;
          z-index: 40;
        }
        .modal {
          width: min(460px, 100%);
          max-height: min(72vh, 640px);
          padding: 20px;
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .modal header {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .modal h2 {
          margin: 0;
          font-family: var(--font-display);
          font-size: 24px;
        }
        .modal input {
          border: 1px solid var(--line-kraft);
          border-radius: 12px;
          padding: 12px 14px;
          background: var(--kraft-strong);
          color: var(--ink);
        }
        .token-list {
          overflow: auto;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .token-row {
          display: flex;
          align-items: center;
          gap: 12px;
          border: 0;
          background: transparent;
          text-align: left;
          padding: 10px 8px;
          border-radius: 12px;
          color: inherit;
        }
        .token-row:hover { background: rgba(26, 18, 12, 0.06); }
        .token-row:disabled { opacity: 0.45; }
        .token-row strong, .token-row span { display: block; }
        .token-row span { font-size: 12px; color: var(--kraft-ink); opacity: 0.7; }
        .ghost {
          border: 0;
          background: transparent;
          font-size: 28px;
          line-height: 1;
          color: inherit;
        }
        .empty { margin: 16px 8px; color: var(--kraft-ink); }
      `}</style>
    </div>
  )
}
