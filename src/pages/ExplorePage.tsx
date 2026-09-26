import { useMemo, useState } from 'react'
import { TokenAddress } from '@/components/TokenAddress'
import { TokenLogo } from '@/components/TokenLogo'
import type { ListedToken } from '@/config/tokens'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useExploreStats } from '@/hooks/useExploreStats'
import { useTokenList } from '@/hooks/useTokenList'
import { EXPLORE_TOKEN_CAP, type TokenMarketStats, type VolumeWindow } from '@/lib/exploreStats'
import { formatSignedPercent, formatUsdCompact, formatUsdPrice } from '@/lib/format'
import { pricingAddress } from '@/lib/prices'

type SortKey = 'price' | 'h1' | 'd1' | 'fdv' | 'volume'
type SortDir = 'asc' | 'desc'

const VOLUME_LABEL: Record<VolumeWindow, string> = {
  h1: '1H volume',
  h24: '1D volume'
}

function metric(stats: TokenMarketStats | undefined, key: SortKey, window: VolumeWindow): number | null {
  if (!stats) return null
  if (key === 'price') return stats.priceUsd
  if (key === 'h1') return stats.change1h
  if (key === 'd1') return stats.change1d
  if (key === 'fdv') return stats.fdvUsd
  return window === 'h1' ? stats.volume1h : stats.volume1d
}

function compareStats(
  a: TokenMarketStats | undefined,
  b: TokenMarketStats | undefined,
  key: SortKey,
  dir: SortDir,
  window: VolumeWindow
): number {
  const av = metric(a, key, window)
  const bv = metric(b, key, window)
  if (av == null && bv == null) return 0
  if (av == null) return 1
  if (bv == null) return -1
  return dir === 'asc' ? av - bv : bv - av
}

function changeClass(value: number | null | undefined): string {
  if (value == null || value === 0) return 'flat'
  return value > 0 ? 'up' : 'down'
}

function priceTitle(source: TokenMarketStats['priceSource']): string | undefined {
  if (source === 'dexscreener') return 'DexScreener'
  if (source === 'coingecko') return 'CoinGecko'
  if (source === 'onchain') return 'PulseX spot'
  return undefined
}

export function ExplorePage() {
  const { chainId, network } = useActiveChainId()
  const tokens = useTokenList(chainId)
  const shown = useMemo(() => tokens.slice(0, EXPLORE_TOKEN_CAP), [tokens])
  const statsQuery = useExploreStats(chainId, shown)
  const [query, setQuery] = useState('')
  const [window, setWindow] = useState<VolumeWindow>('h24')
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'volume', dir: 'desc' })

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const filtered = needle
      ? shown.filter((token) => {
          const address = token.isNative ? '' : token.address.toLowerCase()
          return (
            token.symbol.toLowerCase().includes(needle) ||
            token.name.toLowerCase().includes(needle) ||
            address.includes(needle)
          )
        })
      : shown.slice()
    if (statsQuery.isPending) return filtered
    const book = statsQuery.data?.stats
    filtered.sort((a, b) => {
      const aAddr = pricingAddress(a, network.wrappedNative)
      const bAddr = pricingAddress(b, network.wrappedNative)
      return compareStats(
        aAddr ? book?.get(aAddr) : undefined,
        bAddr ? book?.get(bAddr) : undefined,
        sort.key,
        sort.dir,
        window
      )
    })
    return filtered
  }, [shown, query, statsQuery.isPending, statsQuery.data, sort, window, network.wrappedNative])

  function toggleSort(key: SortKey) {
    setSort((prev) => (prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }))
  }

  const volumeLabel = VOLUME_LABEL[window]

  return (
    <section className="card-kraft explore">
      <header>
        <div>
          <h1>Explore</h1>
          <p>
            Tokens on {network.name}. Default rank is {volumeLabel}, same as Uniswap Explore.
          </p>
        </div>
      </header>

      <div className="toolbar">
        <label className="search">
          <span className="sr-only">Search tokens</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, symbol, or address"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <div className="windows" role="group" aria-label="Volume window">
          <span>Volume</span>
          <button type="button" aria-pressed={window === 'h1'} onClick={() => setWindow('h1')}>
            1H
          </button>
          <button type="button" aria-pressed={window === 'h24'} onClick={() => setWindow('h24')}>
            1D
          </button>
        </div>
      </div>

      <div className="table-scroll">
        <table>
          <caption className="sr-only">Token prices, changes, fully diluted valuation, and volume on {network.name}</caption>
          <thead>
            <tr>
              <th className="rank">#</th>
              <th className="token">Token</th>
              <SortHeader label="Price" sortKey="price" sort={sort} onSort={toggleSort} />
              <SortHeader label="1H" sortKey="h1" sort={sort} onSort={toggleSort} />
              <SortHeader label="1D" sortKey="d1" sort={sort} onSort={toggleSort} />
              <SortHeader label="FDV" sortKey="fdv" sort={sort} onSort={toggleSort} />
              <SortHeader label={volumeLabel} sortKey="volume" sort={sort} onSort={toggleSort} />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td className="empty" colSpan={7}>
                  {shown.length === 0 ? 'Loading tokens…' : 'No tokens match that search.'}
                </td>
              </tr>
            ) : (
              rows.map((token, index) => (
                <TokenRow
                  key={`${token.chainId}-${token.address}`}
                  rank={index + 1}
                  token={token}
                  stats={statsFor(token, network.wrappedNative, statsQuery.data?.stats)}
                  pending={statsQuery.isPending}
                  window={window}
                  chainId={chainId}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className="note">
        Columns match Uniswap Explore tokens: price, 1 hour change, 1 day change, fully diluted valuation (FDV), and volume.
        Price and changes use the highest-liquidity DexScreener pool where the token is the base asset. FDV is that fully diluted value, not pool TVL.
        {volumeLabel} sums USD volume on this network across the pairs DexScreener returns (at most 30 per token).
      </p>
      <p className="note">
        {network.dexScreenerSlug
          ? chainId === 369
            ? 'Prices missing from those pools fall back to CoinGecko, then a PulseX spot price against WPLS. 1 week volume and the 1 day chart are not shown — those series are not in these endpoints.'
            : 'Prices missing from those pools fall back to CoinGecko when the token is listed. 1 week volume and the 1 day chart are not shown — those series are not in these endpoints.'
          : `${network.name} has no DexScreener slug, so change, FDV, and volume are unavailable. Price uses CoinGecko when the token is listed.`}
      </p>

      <style>{`
        .explore { padding: 28px; }
        .explore h1 { font-family: var(--font-display); margin: 0 0 8px; font-size: 32px; }
        .explore header p { margin: 0; color: var(--text-muted); }
        .toolbar {
          display: flex;
          gap: 12px;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          margin: 18px 0 12px;
        }
        .search { flex: 1 1 220px; }
        .search input, .windows button {
          border: 1px solid var(--line);
          background: var(--surface-2);
          color: var(--text);
          border-radius: 999px;
        }
        .search input {
          width: 100%;
          padding: 10px 14px;
        }
        .windows { display: flex; align-items: center; gap: 6px; color: var(--text-muted); font-size: 13px; }
        .windows button { padding: 6px 12px; }
        .windows button[aria-pressed="true"] {
          background: var(--accent);
          color: var(--on-accent);
          border-color: transparent;
        }
        .table-scroll { overflow-x: auto; margin: 0 -4px; }
        table { width: 100%; min-width: 760px; border-collapse: collapse; }
        th, td { padding: 10px 8px; border-bottom: 1px solid var(--line); vertical-align: middle; }
        th {
          font-size: 11px;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--text-dim);
          font-weight: 650;
          text-align: right;
          white-space: nowrap;
        }
        th.rank, td.rank { text-align: right; width: 36px; color: var(--text-dim); font-variant-numeric: tabular-nums; }
        th.token, td.token {
          text-align: left;
          position: sticky;
          left: 0;
          background: var(--surface);
          z-index: 1;
        }
        thead th.token { z-index: 2; }
        th button {
          background: none;
          border: 0;
          padding: 0;
          color: inherit;
          font: inherit;
          letter-spacing: inherit;
          text-transform: inherit;
          cursor: pointer;
        }
        th[aria-sort="ascending"] button,
        th[aria-sort="descending"] button { color: var(--text); }
        .token-cell { display: flex; gap: 10px; align-items: center; min-width: 168px; }
        .token-cell div { min-width: 0; }
        .token-cell strong { display: block; }
        .token-cell .token-name {
          display: block;
          color: var(--text-muted);
          font-size: 12px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 180px;
        }
        td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
        td.up { color: var(--success); }
        td.down { color: var(--danger); }
        td.flat { color: var(--text-muted); }
        td.empty { text-align: left; color: var(--text-muted); }
        .note { margin: 14px 0 0; color: var(--text-dim); font-size: 12px; line-height: 1.45; }
        @media (max-width: 720px) {
          .explore { padding: 18px 14px; }
          .explore h1 { font-size: 26px; }
        }
      `}</style>
    </section>
  )
}

function statsFor(
  token: ListedToken,
  wrappedNative: string | null,
  book: Map<string, TokenMarketStats> | undefined
): TokenMarketStats | undefined {
  const addr = pricingAddress(token, wrappedNative)
  return addr ? book?.get(addr) : undefined
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort
}: {
  label: string
  sortKey: SortKey
  sort: { key: SortKey; dir: SortDir }
  onSort: (key: SortKey) => void
}) {
  const active = sort.key === sortKey
  const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
  const mark = active ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''
  return (
    <th aria-sort={ariaSort}>
      <button type="button" onClick={() => onSort(sortKey)}>
        {label}
        {mark}
      </button>
    </th>
  )
}

function TokenRow({
  rank,
  token,
  stats,
  pending,
  window,
  chainId
}: {
  chainId: number
  rank: number
  token: ListedToken
  stats?: TokenMarketStats
  pending: boolean
  window: VolumeWindow
}) {
  const volume = window === 'h1' ? stats?.volume1h : stats?.volume1d
  const dash = pending ? '…' : '—'
  return (
    <tr>
      <td className="rank">{rank}</td>
      <td className="token">
        <div className="token-cell">
          <TokenLogo token={token} />
          <div>
            <strong>{token.symbol}</strong>
            <span className="token-name">{token.name}</span>
            <TokenAddress chainId={chainId} token={token} />
          </div>
        </div>
      </td>
      <td className="num" title={priceTitle(stats?.priceSource ?? null)}>
        {pending ? dash : formatUsdPrice(stats?.priceUsd)}
      </td>
      <td className={`num ${pending ? '' : changeClass(stats?.change1h)}`}>{pending ? dash : formatSignedPercent(stats?.change1h)}</td>
      <td className={`num ${pending ? '' : changeClass(stats?.change1d)}`}>{pending ? dash : formatSignedPercent(stats?.change1d)}</td>
      <td className="num">{pending ? dash : formatUsdCompact(stats?.fdvUsd)}</td>
      <td className="num">{pending ? dash : formatUsdCompact(volume)}</td>
    </tr>
  )
}
