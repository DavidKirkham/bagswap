import { useEffect, useMemo, useState } from 'react'
import { isAddress } from 'viem'
import { useAccount, useReadContract } from 'wagmi'
import { ERC20_ABI } from '@/config/abis'
import { currencyKey, type ListedToken } from '@/config/tokens'
import { useListedBalances } from '@/hooks/useTokenBalance'
import { useImportedToken } from '@/hooks/useTokenList'
import { formatRawAmount } from '@/lib/format'
import { groupPickerTokens, pickerBalanceLabel, type PickerBalance } from '@/lib/tokenPicker'
import { favoriteKeys, pushRecent, recentKeys, toggleFavorite } from '@/lib/tokenPrefs'
import { TokenLogo } from './TokenLogo'

function sourceLine(token: ListedToken): string {
  const origin =
    token.source === 'curated' ? 'curated list' : token.source === 'imported' ? 'imported' : 'token list'
  return `${token.name} · ${origin}`
}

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
  const [prefsTick, setPrefsTick] = useState(0)
  const { address, isConnected } = useAccount()
  const { token: imported, loading, error } = useImportedToken(query, chainId)
  const importIsNew = Boolean(imported && !tokens.some((token) => currencyKey(token) === currencyKey(imported)))

  useEffect(() => {
    if (!open) {
      setQuery('')
      return
    }
    setPrefsTick((tick) => tick + 1)
  }, [open])

  const { balances, connected } = useListedBalances(tokens, chainId, true, open)
  const importRead = useReadContract({
    address: importIsNew && imported && isAddress(imported.address) ? (imported.address as `0x${string}`) : undefined,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId,
    query: { enabled: Boolean(open && isConnected && address && importIsNew && imported && isAddress(imported.address)) }
  })

  const { pinned, wallet, rest } = useMemo(
    () => groupPickerTokens(tokens, query, connected ? balances : null, favoriteKeys(), recentKeys()),
    [balances, connected, prefsTick, query, tokens]
  )

  if (!open) return null

  const pastedAddress = isAddress(query.trim(), { strict: false })
  const showImport = Boolean(pastedAddress && importIsNew && imported)
  const favs = favoriteKeys()
  const importValue = typeof importRead.data === 'bigint' ? importRead.data : undefined
  const importDecimals = Math.max(0, Math.min(255, Math.floor(Number(imported?.decimals) || 18)))
  const importBalance: PickerBalance | undefined = !connected || !imported
    ? undefined
    : importValue != null
      ? { value: importValue, formatted: formatRawAmount(importValue, importDecimals), status: 'ready' }
      : importRead.isError
        ? { value: 0n, formatted: '', status: 'error' }
        : { value: 0n, formatted: '', status: 'loading' }

  function choose(token: ListedToken) {
    pushRecent(token)
    onSelect(token)
    onClose()
  }

  function star(token: ListedToken) {
    toggleFavorite(token)
    setPrefsTick((tick) => tick + 1)
  }

  const showPinned = pinned.length > 0
  const showWallet = wallet.length > 0
  const showAllHeader = (showPinned || showWallet) && rest.length > 0
  const nothing = pinned.length === 0 && wallet.length === 0 && rest.length === 0

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal card-kraft" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Select a token">
        <header>
          <h2>Select a token</h2>
          <button type="button" className="ghost" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or paste address" />
        <div className="token-list">
          {showImport && imported ? (
            <TokenOption
              token={imported}
              detail="Unknown / imported — unverified contract. Scam, honeypot, and fee-on-transfer / tax-token risk. Not a safety guarantee if you continue."
              selected={Boolean(selected && currencyKey(selected) === currencyKey(imported))}
              balance={importBalance}
              showBalance={connected}
              starred={false}
              showStar={false}
              onChoose={choose}
              onToggleStar={star}
            />
          ) : null}
          {showPinned ? <p className="token-section">Pinned</p> : null}
          {pinned.map((token) => (
            <TokenOption
              key={currencyKey(token)}
              token={token}
              detail={sourceLine(token)}
              selected={Boolean(selected && currencyKey(selected) === currencyKey(token))}
              balance={connected ? balances.get(currencyKey(token)) : undefined}
              showBalance={connected}
              starred
              onChoose={choose}
              onToggleStar={star}
            />
          ))}
          {showWallet ? <p className="token-section">In your wallet</p> : null}
          {wallet.map((token) => (
            <TokenOption
              key={currencyKey(token)}
              token={token}
              detail={sourceLine(token)}
              selected={Boolean(selected && currencyKey(selected) === currencyKey(token))}
              balance={balances.get(currencyKey(token))}
              showBalance
              starred={favs.includes(currencyKey(token))}
              onChoose={choose}
              onToggleStar={star}
            />
          ))}
          {showAllHeader ? <p className="token-section">All tokens</p> : null}
          {rest.map((token) => (
            <TokenOption
              key={currencyKey(token)}
              token={token}
              detail={sourceLine(token)}
              selected={Boolean(selected && currencyKey(selected) === currencyKey(token))}
              balance={connected ? balances.get(currencyKey(token)) : undefined}
              showBalance={connected}
              starred={favs.includes(currencyKey(token))}
              onChoose={choose}
              onToggleStar={star}
            />
          ))}
          {nothing && !showImport && loading ? <p className="empty">Looking up that contract…</p> : null}
          {nothing && !showImport && !loading && error ? <p className="empty">{error}</p> : null}
          {nothing && !showImport && !loading && !error ? (
            <p className="empty">No tokens match that search.</p>
          ) : null}
        </div>
      </div>
      <style>{`
        .modal-backdrop {
          position: fixed; inset: 0; background: rgba(8, 14, 24, 0.78);
          display: grid; place-items: center; z-index: 40;
          padding: max(16px, env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 0px)) max(16px, env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px));
        }
        .modal {
          width: min(480px, 100%);
          max-height: min(72dvh, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 24px), 640px);
          padding: 20px; display: flex; flex-direction: column; gap: 14px;
        }
        .modal header { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
        .modal h2 { margin: 0; font-family: var(--font-display); font-size: 24px; }
        .modal input {
          border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px;
          min-height: 44px; background: var(--surface-2); color: var(--text);
        }
        .token-list { overflow: auto; display: flex; flex-direction: column; gap: 4px; -webkit-overflow-scrolling: touch; }
        .token-section {
          position: sticky; top: 0; z-index: 1;
          margin: 6px 0 0; padding: 8px 8px 4px;
          background: var(--surface);
          color: var(--accent);
          font-size: 11px; font-weight: 700; letter-spacing: 0.07em; text-transform: uppercase;
        }
        .token-row {
          display: flex; align-items: center; gap: 12px; border: 0; background: transparent;
          text-align: left; padding: 12px 8px; min-height: 52px; border-radius: 12px; color: inherit;
        }
        .token-row:hover, .token-row:focus-visible { background: var(--accent-soft); }
        .token-row:disabled { opacity: 0.45; }
        .token-copy { flex: 1; min-width: 0; }
        .token-copy strong, .token-copy span { display: block; }
        .token-copy span {
          font-size: 12px; color: var(--text-muted); opacity: 0.9;
          overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        }
        .token-balance {
          flex: none; font-variant-numeric: tabular-nums; font-size: 13px; font-weight: 650;
          color: var(--text); white-space: nowrap;
        }
        .token-balance.muted { color: var(--text-dim); font-weight: 500; }
        .star {
          flex: none; width: 40px; height: 40px; display: inline-flex; align-items: center; justify-content: center;
          color: var(--accent); font-size: 16px;
        }
        .ghost {
          border: 0; background: transparent; font-size: 28px; line-height: 1; color: inherit;
          min-width: 44px; min-height: 44px; display: inline-flex; align-items: center; justify-content: center;
        }
        .empty { margin: 16px 8px; color: var(--text-muted); overflow-wrap: anywhere; }
        @media (max-width: 480px) {
          .modal { padding: 16px; max-height: min(85dvh, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 16px)); }
          .modal h2 { font-size: 20px; }
        }
      `}</style>
    </div>
  )
}

function TokenOption({
  token,
  detail,
  selected,
  balance,
  showBalance,
  starred,
  showStar = true,
  onChoose,
  onToggleStar
}: {
  token: ListedToken
  detail: string
  selected: boolean
  balance?: PickerBalance
  showBalance: boolean
  starred: boolean
  showStar?: boolean
  onChoose: (token: ListedToken) => void
  onToggleStar: (token: ListedToken) => void
}) {
  const label = showBalance ? pickerBalanceLabel(balance) : null
  return (
    <button type="button" className="token-row" disabled={selected} onClick={() => onChoose(token)}>
      <TokenLogo token={token} />
      <div className="token-copy">
        <strong>{token.symbol}</strong>
        <span>{detail}</span>
      </div>
      {label ? <span className={label.muted ? 'token-balance muted' : 'token-balance'}>{label.text}</span> : null}
      {showStar ? (
        <span
          className="star"
          onClick={(event) => {
            event.stopPropagation()
            onToggleStar(token)
          }}
          role="presentation"
        >
          {starred ? '★' : '☆'}
        </span>
      ) : null}
    </button>
  )
}
