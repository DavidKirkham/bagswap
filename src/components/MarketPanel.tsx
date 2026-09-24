import { CurrencyAmount, Percent } from '@uniswap/sdk-core'
import { useEffect, useState } from 'react'
import { usePublicClient } from 'wagmi'
import { PULSE_VENUES } from '@/config/venues'
import { getFeeConfig, feePolicyLabel, feePolicyLabelTreasury } from '@/config/fees'
import { lifiAtomicFeeEnabled } from '@/config/feeSkimmer'
import { pulseAtomicFeeEnabled } from '@/config/feeRouter'
import { getNetwork } from '@/config/networks'
import type { ListedToken } from '@/config/tokens'
import { listedToToken } from '@/config/tokens'
import { formatAmount, formatPercent, formatPrice, formatRawAmount } from '@/lib/format'
import { hopLabel, priceImpactWarning, routeLabel, type BagTrade, type PulseQuote } from '@/lib/quotes'
import { wrapKind } from '@/lib/swap'
import { dexScreenerEmbed, fetchDexScreenerForToken, getFactoryPairAddress, wrappedAddress } from '@/lib/charts'
import { explorerAddressUrl as pulseAddressUrl, shortenAddress } from '@/lib/currency'
import { explorerAddressUrl } from '@/config/networks'
import type { LiFiQuote } from '@/lib/lifi'
import { lifiRouteLabel } from '@/lib/lifi'

export function MarketPanel({
  chainId,
  input,
  output,
  trade,
  pulseQuote,
  alternatives,
  lifi,
  loading,
  error,
  slippageBips,
  wrap
}: {
  chainId: number
  input?: ListedToken
  output?: ListedToken
  trade?: BagTrade
  pulseQuote?: PulseQuote
  alternatives?: PulseQuote[]
  lifi?: LiFiQuote | null
  loading?: boolean
  error?: string | null
  slippageBips: number
  wrap?: ReturnType<typeof wrapKind>
}) {
  const network = getNetwork(chainId)
  const fee = getFeeConfig()
  const client = usePublicClient({ chainId })
  const [pair, setPair] = useState<string | null>(null)
  const [chartSlug, setChartSlug] = useState('pulsechain')
  const slippage = `${(slippageBips / 100).toFixed(2)}%`
  const minOut = trade && trade.minimumAmountOut(new Percent(slippageBips, 10_000))
  const execPrice = trade?.executionPrice

  useEffect(() => {
    if (!input || !output) {
      setPair(null)
      return
    }
    const tokenIn = input
    const tokenOut = output
    let cancelled = false
    async function load() {
      if (chainId === 369 && client) {
        try {
          const a = listedToToken(tokenIn)
          const b = listedToToken(tokenOut)
          const factory = pulseQuote?.venue.factory ?? PULSE_VENUES[0].factory
          const address = await getFactoryPairAddress(client, factory, wrappedAddress(a), wrappedAddress(b))
          if (!cancelled && address) {
            setPair(address)
            setChartSlug('pulsechain')
            return
          }
        } catch {
          /* fall through to DexScreener */
        }
      }
      const slug = network.dexScreenerSlug
      const token = tokenOut.isNative ? tokenIn : tokenOut
      if (!slug || token.isNative) {
        if (!cancelled) setPair(null)
        return
      }
      const stats = await fetchDexScreenerForToken(token.address, slug)
      if (!cancelled) {
        setPair(stats?.pairAddress ?? null)
        setChartSlug(slug)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [client, chainId, input, output, network.dexScreenerSlug, pulseQuote?.venue.factory])

  return (
    <aside className="card-dark market">
      <h2>Market</h2>
      <p className="lede">
        {network.name} · chain id {network.id}
      </p>
      {wrap ? (
        <p>This is a wrap / unwrap against WPLS. No AMM hop is required. No BagSwap fee.</p>
      ) : loading ? (
        <p>Finding a route…</p>
      ) : trade ? (
        <>
        <dl>
          <div>
            <dt>Rate</dt>
            <dd>
              1 {input?.symbol} = {formatPrice(execPrice)} {output?.symbol}
            </dd>
          </div>
          <div>
            <dt>Route</dt>
            <dd>{routeLabel(trade, pulseQuote?.venue)}</dd>
          </div>
          <div className={priceImpactWarning(trade.priceImpact) !== 'none' ? `impact-${priceImpactWarning(trade.priceImpact)}` : undefined}>
            <dt>Price impact</dt>
            <dd>{formatPercent(trade.priceImpact)}</dd>
          </div>
          <div>
            <dt>Minimum received</dt>
            <dd>
              {formatAmount(minOut as CurrencyAmount<never>)} {output?.symbol}
            </dd>
          </div>
        </dl>
        {alternatives && alternatives.length > 1 ? (
          <details className="alts">
            <summary>Other quoted venues ({alternatives.length})</summary>
            <ul>
              {alternatives.map((alt) => {
                const selected = alt.venue.id === pulseQuote?.venue.id && hopLabel(alt.trade) === hopLabel(trade)
                return (
                  <li key={`${alt.venue.id}-${hopLabel(alt.trade)}`} className={selected ? 'on' : ''}>
                    <strong>{alt.venue.name}</strong>
                    <span>{hopLabel(alt.trade)}</span>
                    <span>
                      {formatAmount(alt.trade.outputAmount as CurrencyAmount<never>)} {output?.symbol}
                      {' · '}
                      {formatPercent(alt.trade.priceImpact)} impact
                    </span>
                    {selected ? <em>selected</em> : null}
                  </li>
                )
              })}
            </ul>
          </details>
        ) : null}
        </>
      ) : lifi ? (
        <dl>
          <div>
            <dt>You receive</dt>
            <dd>
              {formatRawAmount(BigInt(lifi.estimate.toAmount), output?.decimals ?? 18)} {output?.symbol}
            </dd>
          </div>
          <div>
            <dt>Route</dt>
            <dd>{lifiRouteLabel(lifi)}</dd>
          </div>
        </dl>
      ) : (
        <p>{error ?? (network.swapBackend === 'none' ? `No verified swap backend on ${network.name} yet.` : 'Enter an amount to quote.')}</p>
      )}
      <p className="fee">
        {fee.enabled && fee.recipient
          ? network.swapBackend === 'lifi'
            ? lifiAtomicFeeEnabled(chainId)
              ? feePolicyLabelTreasury(fee.bps) + ' · in this swap'
              : feePolicyLabel(fee.bps) + ' · waived until fee skimmer is set'
            : pulseAtomicFeeEnabled(chainId)
              ? feePolicyLabel(fee.bps) + ' · in this swap'
              : feePolicyLabel(fee.bps)
          : 'BagSwap fee off'} · slippage {slippage}
      </p>
      {pair ? (
        <iframe title="Market chart" className="chart" src={dexScreenerEmbed(pair, chartSlug)} loading="lazy" referrerPolicy="no-referrer" />
      ) : null}
      <div className="meta">
        <h3>Contracts</h3>
        {chainId === 369 ? (
          <ul className="venues">
            {(pulseQuote ? [pulseQuote.venue] : PULSE_VENUES).slice(0, pulseQuote ? 1 : 4).map((venue) => (
              <li key={venue.id}>
                {venue.name} router{' '}
                <a href={pulseAddressUrl(venue.router)} target="_blank" rel="noopener noreferrer">
                  {shortenAddress(venue.router)}
                </a>
              </li>
            ))}
            {pulseQuote ? (
              <li>
                Also quoted: {PULSE_VENUES.filter((venue) => venue.id !== pulseQuote.venue.id).map((venue) => venue.name).join(', ')}
              </li>
            ) : null}
          </ul>
        ) : network.swapBackend === 'lifi' ? (
          <p>
            Same-chain swaps via LI.FI. Routers are returned per quote — BagSwap does not hardcode unverified routers.
            {network.wrappedNative ? (
              <>
                {' '}
                Wrapped native{' '}
                <a href={explorerAddressUrl(chainId, network.wrappedNative)} target="_blank" rel="noopener noreferrer">
                  {shortenAddress(network.wrappedNative)}
                </a>
                .
              </>
            ) : null}
          </p>
        ) : (
          <p>No verified swap backend on {network.name} yet. You can still add the chain to your wallet.</p>
        )}
      </div>
      <style>{`
        .market { padding: 28px; min-height: 420px; min-width: 0; overflow: hidden; }
        .market h2 { margin: 0; font-family: var(--font-display); font-size: 32px; }
        .lede { color: var(--violet); margin: 6px 0 18px; overflow-wrap: anywhere; }
        dl { display: grid; gap: 12px; margin: 0 0 16px; }
        dl div { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
        dt { color: var(--text-muted); flex: 0 1 auto; }
        dd { margin: 0; text-align: right; flex: 1 1 140px; min-width: 0; overflow-wrap: anywhere; }
        .fee { color: var(--text-muted); font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; }
        .chart {
          display: block;
          width: 100%;
          height: 280px;
          max-height: min(280px, 42vh);
          border: 0;
          border-radius: 16px;
          margin: 12px 0;
          background: var(--surface);
        }
        .meta h3 { margin: 16px 0 8px; font-size: 14px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-dim); }
        .meta p, .venues { overflow-wrap: anywhere; }
        .alts { margin: 0 0 16px; color: var(--text-muted); font-size: 13px; }
        .alts summary { cursor: pointer; color: var(--accent); min-height: 40px; display: inline-flex; align-items: center; }
        .alts ul { list-style: none; padding: 8px 0 0; margin: 0; display: grid; gap: 8px; }
        .alts li { display: grid; gap: 2px; padding: 8px; border: 1px solid var(--line); border-radius: 12px; overflow-wrap: anywhere; }
        .alts li.on { border-color: var(--accent); background: var(--accent-soft); }
        .alts em { color: var(--accent); font-style: normal; font-size: 12px; }
        .venues { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; font-size: 13px; color: var(--text-muted); }
        .impact-medium dd { color: #c48a12; font-weight: 700; }
        .impact-high dd, .impact-blocked dd { color: var(--danger); font-weight: 700; }
        @media (max-width: 960px) {
          .market { min-height: 0; }
          .chart { height: 220px; max-height: min(220px, 36vh); }
        }
        @media (max-width: 720px) {
          .market { padding: 16px; }
          .market h2 { font-size: 24px; }
          .chart { height: 180px; max-height: min(180px, 32vh); }
        }
        @media (max-width: 480px) {
          .market { padding: 14px; }
          .chart { height: 160px; max-height: 160px; }
        }
      `}</style>
    </aside>
  )
}
