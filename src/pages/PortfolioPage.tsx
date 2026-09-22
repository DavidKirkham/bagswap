import { useMemo, useState, useSyncExternalStore } from 'react'
import { isAddress } from 'viem'
import { useAccount, useBalance, useReadContracts } from 'wagmi'
import { ERC20_ABI } from '@/config/abis'
import { explorerTxUrl } from '@/config/networks'
import { isNativeListed, type ListedToken } from '@/config/tokens'
import { TokenLogo } from '@/components/TokenLogo'
import { WalletButton } from '@/components/WalletButton'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useTokenList } from '@/hooks/useTokenList'
import { useUsdPrices } from '@/hooks/useUsdPrices'
import { shortenAddress } from '@/lib/currency'
import { formatNativeValue, formatRawAmount, formatUsd, formatUsdPrice } from '@/lib/format'
import { pricingAddress } from '@/lib/prices'
import { listLocalTx, subscribeTxLog } from '@/lib/txLog'

const HIDE_SMALL_KEY = 'bagswap.hideSmallBalances'
const LIST_CAP = 48

function dustFloor(decimals: number): bigint {
  const exp = Math.max(0, Math.min(255, decimals) - 4)
  return 10n ** BigInt(exp)
}

function formatUnitsLoose(value: bigint, decimals: number): string {
  const safe = Number.isFinite(decimals) ? Math.max(0, Math.min(255, Math.floor(decimals))) : 18
  return formatRawAmount(value, safe, 6)
}

function shareLabel(part: number | null, total: number): string {
  if (part == null || !(total > 0)) return '—'
  const pct = (part / total) * 100
  if (pct > 0 && pct < 0.1) return '<0.1%'
  return `${pct.toFixed(1)}%`
}

type Row = {
  token: ListedToken
  balance: bigint
  formatted: string
  usd: number | null
  native: number | null
  priceUsd: number | null
  priceNative: number | null
}

export function PortfolioPage() {
  const { address, isConnected } = useAccount()
  const { chainId, network } = useActiveChainId()
  const listed = useTokenList(chainId)
  const tokens = useMemo(() => listed.slice(0, LIST_CAP), [listed])
  const txs = useSyncExternalStore(subscribeTxLog, listLocalTx, listLocalTx)
  const [hideSmall, setHideSmall] = useState(() => {
    try {
      return localStorage.getItem(HIDE_SMALL_KEY) !== '0'
    } catch {
      return true
    }
  })

  const nativeToken = useMemo(() => tokens.find((token) => isNativeListed(token)), [tokens])
  const erc20s = useMemo(
    () => tokens.filter((token) => !isNativeListed(token) && isAddress(token.address)),
    [tokens]
  )

  const nativeBal = useBalance({
    address,
    chainId,
    query: { enabled: Boolean(address && isConnected && chainId) }
  })

  const erc20Bals = useReadContracts({
    contracts:
      address != null
        ? erc20s.map((token) => ({
            address: token.address as `0x${string}`,
            abi: ERC20_ABI,
            functionName: 'balanceOf' as const,
            args: [address] as const,
            chainId
          }))
        : [],
    query: { enabled: Boolean(address && isConnected && chainId && erc20s.length > 0) }
  })

  const prices = useUsdPrices(chainId, tokens, isConnected)
  const wrapped = network.wrappedNative?.toLowerCase() ?? null

  const rows = useMemo<Row[]>(() => {
    if (!isConnected) return []
    const out: Row[] = []
    const push = (token: ListedToken, balance: bigint, formatted: string) => {
      if (balance === 0n) return
      if (hideSmall && balance < dustFloor(token.decimals)) return
      const key = pricingAddress(token, wrapped)
      const quote = key ? prices.data?.quotes.get(key) : undefined
      const amount = Number(formatted)
      const priceUsd = quote?.usd ?? null
      const priceNative = quote?.native ?? null
      const usd = priceUsd != null && Number.isFinite(amount) ? amount * priceUsd : null
      const native = priceNative != null && Number.isFinite(amount) ? amount * priceNative : null
      out.push({ token, balance, formatted, usd, native, priceUsd, priceNative })
    }

    if (nativeToken) {
      const value = nativeBal.data?.value ?? 0n
      const formatted = nativeBal.data?.formatted ?? formatUnitsLoose(value, nativeToken.decimals)
      push(nativeToken, value, formatted)
    }

    erc20s.forEach((token, index) => {
      const result = erc20Bals.data?.[index]
      if (!result || result.status !== 'success') return
      const value = result.result
      push(token, value, formatUnitsLoose(value, token.decimals))
    })

    out.sort((a, b) => {
      const aUsd = a.usd
      const bUsd = b.usd
      if (aUsd != null && bUsd != null) return bUsd - aUsd
      if (aUsd != null) return -1
      if (bUsd != null) return 1
      const aNat = a.native
      const bNat = b.native
      if (aNat != null && bNat != null) return bNat - aNat
      if (a.balance === b.balance) return 0
      return a.balance > b.balance ? -1 : 1
    })
    return out
  }, [
    erc20Bals.data,
    erc20s,
    hideSmall,
    isConnected,
    nativeBal.data,
    nativeToken,
    prices.data,
    wrapped
  ])

  const balancesLoading = Boolean(
    isConnected && (nativeBal.isLoading || (erc20s.length > 0 && erc20Bals.isLoading))
  )
  const pricesLoading = Boolean(isConnected && prices.isFetching && !prices.data)

  const usdTotal = useMemo(() => {
    let total = 0
    let priced = 0
    let unpriced = 0
    for (const row of rows) {
      if (row.usd != null) {
        total += row.usd
        priced += 1
      } else {
        unpriced += 1
      }
    }
    return { total, priced, unpriced, partial: priced > 0 && unpriced > 0 }
  }, [rows])

  const nativeTotal = useMemo(() => {
    let total = 0
    let priced = 0
    for (const row of rows) {
      if (row.native != null) {
        total += row.native
        priced += 1
      }
    }
    return { total, priced }
  }, [rows])

  const headerValue =
    usdTotal.priced > 0
      ? formatUsd(usdTotal.total)
      : nativeTotal.priced > 0
        ? formatNativeValue(nativeTotal.total, network.nativeSymbol)
        : pricesLoading || balancesLoading
          ? '…'
          : '—'

  const headerNote = (() => {
    if (!isConnected) return 'Connect a wallet to load balances and prices.'
    if (usdTotal.priced > 0 && usdTotal.partial) {
      return `USD · partial — ${usdTotal.unpriced} token${usdTotal.unpriced === 1 ? '' : 's'} unpriced`
    }
    if (usdTotal.priced > 0) return 'USD'
    if (nativeTotal.priced > 0) return `${network.nativeSymbol} equivalent · USD unavailable`
    if (pricesLoading) return 'Fetching public prices…'
    return 'Prices from DexScreener, CoinGecko, then PulseX WPLS spot'
  })()

  return (
    <section className="card-kraft portfolio">
      <header>
        <div>
          <h1>Portfolio value</h1>
          <p className="total" aria-live="polite">
            {headerValue}
          </p>
          <p>
            {isConnected && address ? shortenAddress(address) : 'Wallet disconnected'} · {network.name} ({network.id})
            {' · '}
            {headerNote}
          </p>
        </div>
        {isConnected ? (
          <label className="hide-small">
            <input
              type="checkbox"
              checked={hideSmall}
              onChange={(event) => {
                const next = event.target.checked
                setHideSmall(next)
                try {
                  localStorage.setItem(HIDE_SMALL_KEY, next ? '1' : '0')
                } catch {
                  /* ignore */
                }
              }}
            />
            Hide small balances
          </label>
        ) : null}
      </header>

      <h2>Tokens</h2>
      {!isConnected ? (
        <div className="empty">
          <p>Connect a wallet to load listed-token balances and current values on {network.name}.</p>
          <WalletButton />
        </div>
      ) : (
        <>
          <div className="bals-head" aria-hidden="true">
            <span>Token</span>
            <span>Balance</span>
            <span>Price</span>
            <span>Value</span>
            <span>%</span>
          </div>
          {balancesLoading ? (
            <ul className="bals">
              <li className="loading">Loading balances…</li>
            </ul>
          ) : (
            <ul className="bals">
              {rows.map((row) => (
                <li key={`${row.token.chainId}-${row.token.address}`}>
                  <TokenLogo token={row.token} />
                  <div className="meta">
                    <strong>{row.token.symbol}</strong>
                    <em>{row.token.name}</em>
                  </div>
                  <span className="fig bal">{row.formatted}</span>
                  <span className="fig px">{pricesLoading ? '…' : formatUsdPrice(row.priceUsd)}</span>
                  <span className="fig val">{pricesLoading ? '…' : formatUsd(row.usd)}</span>
                  <span className="fig pct">{shareLabel(row.usd, usdTotal.total)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="empty-note bals-empty">
            No listed-token balances on {network.name} yet
            {hideSmall ? ' (small balances hidden).' : '.'} Native and curated tokens are checked first. Unpriced tokens
            show — and are excluded from the USD total.
          </p>
        </>
      )}

      <h2>Activity</h2>
      <ul className="activity">
        {txs.map((tx) => (
          <li key={tx.hash}>
            <span>{tx.kind}</span> {tx.summary}{' '}
            <a href={explorerTxUrl(chainId, tx.hash)} target="_blank" rel="noopener noreferrer">
              {tx.hash.slice(0, 10)}…
            </a>
          </li>
        ))}
      </ul>
      {txs.length === 0 ? (
        <p className="empty-note">No local activity yet. Swaps and limit orders you send from this browser appear here.</p>
      ) : null}

      <style>{`
        .portfolio { padding: 28px; }
        .portfolio header { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
        .portfolio h1, .portfolio h2 { font-family: var(--font-display); margin: 0; }
        .portfolio h1 { font-size: 22px; color: var(--text-muted); font-weight: 650; }
        .portfolio .total {
          margin: 8px 0 0;
          font-size: clamp(32px, 5vw, 48px);
          font-weight: 750;
          letter-spacing: -0.03em;
          color: var(--text);
          font-variant-numeric: tabular-nums;
        }
        .portfolio header p { margin: 6px 0 0; color: var(--text-muted); }
        .portfolio h2 { margin: 22px 0 12px; font-size: 20px; color: var(--text); }
        .hide-small { display: flex; align-items: center; gap: 8px; color: var(--text-muted); font-size: 13px; }
        .bals-head, .bals li {
          display: grid;
          grid-template-columns: 36px minmax(0, 1.4fr) minmax(88px, 1fr) minmax(88px, 0.9fr) minmax(88px, 0.9fr) 56px;
          gap: 10px;
          align-items: center;
        }
        .bals-head {
          font-size: 11px;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--text-dim);
          padding: 0 0 8px;
          border-bottom: 1px solid var(--line);
        }
        .bals-head span:nth-child(n+2), .fig { text-align: right; font-variant-numeric: tabular-nums; }
        .bals, .activity { list-style: none; padding: 0; margin: 0; }
        .bals li, .activity li {
          padding: 10px 0;
          border-bottom: 1px solid var(--line);
          color: var(--text);
        }
        .bals .meta { min-width: 0; display: grid; }
        .bals li em { font-style: normal; font-size: 12px; color: var(--text-muted); }
        .bals li.loading { color: var(--text-dim); display: flex; }
        .fig.px, .fig.pct { color: var(--text-muted); font-size: 13px; }
        .empty {
          display: grid; gap: 14px; justify-items: start;
          background: var(--surface-2); border: 1px solid var(--line);
          border-radius: var(--radius-lg); padding: 18px;
        }
        .empty p, .empty-note { margin: 0; color: var(--text-muted); }
        .bals:not(:empty) + .bals-empty { display: none; }
        .activity { display: grid; }
        .activity a { color: var(--accent); }
        @media (max-width: 720px) {
          .bals-head { display: none; }
          .bals li {
            grid-template-columns: 36px minmax(0, 1fr) auto;
          }
          .fig.bal { grid-column: 3; grid-row: 1; }
          .fig.px, .fig.val, .fig.pct { grid-column: 3; }
          .fig.px { grid-row: 2; }
          .fig.val { grid-row: 3; font-weight: 650; }
          .fig.pct { grid-row: 4; }
          .meta { grid-row: 1 / span 4; }
        }
      `}</style>
    </section>
  )
}
