import { useMemo, useState } from 'react'
import { isAddress } from 'viem'
import type { ListedToken } from '@/config/tokens'
import { currencyKey } from '@/config/tokens'
import { useImportedToken } from '@/hooks/useTokenList'
import { favoriteKeys, pushRecent, recentKeys, toggleFavorite } from '@/lib/tokenPrefs'
import { TokenLogo } from './TokenLogo'

export function TokenModal({
  open,
  tokens,
  selected,
  chainId,
  onClose,
  onSelect
}: {
  open: boolean
  tokens: ListedToken[]
  selected?: ListedToken
  chainId: number
  onClose: () => void
  onSelect: (token: ListedToken) => void
}) {
  const [query, setQuery] = useState('')
  const { token: imported, loading, error } = useImportedToken(query, chainId)
  const favs = favoriteKeys()
  const recents = recentKeys()

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const sorted = [...tokens].sort((a, b) => {
      const ak = currencyKey(a)
      const bk = currencyKey(b)
      const as = (favs.includes(ak) ? 0 : 1) + (recents.includes(ak) ? 0 : 1)
      const bs = (favs.includes(bk) ? 0 : 1) + (recents.includes(bk) ? 0 : 1)
      if (as !== bs) return as - bs
      return a.symbol.localeCompare(b.symbol)
    })
    if (!q) return sorted
    return sorted.filter(
      (token) =>
        token.symbol.toLowerCase().includes(q) ||
        token.name.toLowerCase().includes(q) ||
        token.address.toLowerCase() === q
    )
  }, [tokens, query, favs, recents])

  if (!open) return null

  const pastedAddress = isAddress(query.trim(), { strict: false })
  const showImport = pastedAddress && imported && !tokens.some((t) => currencyKey(t) === currencyKey(imported))

  function choose(token: ListedToken) {
    pushRecent(token)
    onSelect(token)
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal card-kraft" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
        <header>
          <h2>Select a token</h2>
          <button type="button" className="ghost" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or paste address" />
        <div className="token-list">
          {showImport && imported ? (
            <button type="button" className="token-row" onClick={() => choose(imported)}>
              <TokenLogo token={imported} />
              <div>
                <strong>{imported.symbol}</strong>
                <span>Unknown / imported — unverified contract. Scam and honeypot risk. Not a safety guarantee if you continue.</span>
              </div>
            </button>
          ) : null}
          {filtered.map((token) => (
            <button
              type="button"
              key={currencyKey(token)}
              className="token-row"
              disabled={selected && currencyKey(selected) === currencyKey(token)}
              onClick={() => choose(token)}
            >
              <TokenLogo token={token} />
              <div>
                <strong>{token.symbol}</strong>
                <span>
                  {token.name} · {token.source === 'curated' ? 'curated list' : token.source === 'imported' ? 'imported' : 'token list'}
                </span>
              </div>
              <span
                className="star"
                onClick={(event) => {
                  event.stopPropagation()
                  toggleFavorite(token)
                }}
                role="presentation"
              >
                {favs.includes(currencyKey(token)) ? '★' : '☆'}
              </span>
            </button>
          ))}
          {filtered.length === 0 && !showImport && loading ? <p className="empty">Looking up that contract…</p> : null}
          {filtered.length === 0 && !showImport && !loading && error ? <p className="empty">{error}</p> : null}
          {filtered.length === 0 && !showImport && !loading && !error ? <p className="empty">No tokens match that search.</p> : null}
        </div>
      </div>
      <style>{`
        .modal-backdrop {
          position: fixed; inset: 0; background: rgba(8, 14, 24, 0.78);
          display: grid; place-items: center; padding: 24px; z-index: 40;
        }
        .modal { width: min(460px, 100%); max-height: min(72vh, 640px); padding: 20px; display: flex; flex-direction: column; gap: 14px; }
        .modal header { display: flex; justify-content: space-between; align-items: center; }
        .modal h2 { margin: 0; font-family: var(--font-display); font-size: 24px; }
        .modal input { border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; background: var(--surface-2); color: var(--text); }
        .token-list { overflow: auto; display: flex; flex-direction: column; gap: 4px; }
        .token-row {
          display: flex; align-items: center; gap: 12px; border: 0; background: transparent;
          text-align: left; padding: 10px 8px; border-radius: 12px; color: inherit;
        }
        .token-row:hover { background: var(--accent-soft); }
        .token-row:disabled { opacity: 0.45; }
        .token-row strong, .token-row span { display: block; }
        .token-row span { font-size: 12px; color: var(--text-muted); opacity: 0.9; }
        .star { margin-left: auto; color: var(--accent); }
        .ghost { border: 0; background: transparent; font-size: 28px; line-height: 1; color: inherit; }
        .empty { margin: 16px 8px; color: var(--text-muted); }
      `}</style>
    </div>
  )
}
