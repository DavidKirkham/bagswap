import { CurrencyAmount, Percent } from '@uniswap/sdk-core'
import { useEffect, useState } from 'react'
import { usePublicClient } from 'wagmi'
import { PULSEX_V2 } from '@/config/chain'
import { getFeeConfig, feePercentLabel } from '@/config/fees'
import { getNetwork } from '@/config/networks'
import type { ListedToken } from '@/config/tokens'
import { listedToToken } from '@/config/tokens'
import { formatAmount, formatPercent, formatPrice, formatRawAmount } from '@/lib/format'
import { routeLabel, type BagTrade } from '@/lib/quotes'
import { wrapKind } from '@/lib/swap'
import { dexScreenerEmbed, fetchDexScreenerForToken, getPulseXPairAddress, wrappedAddress } from '@/lib/charts'
import { explorerAddressUrl as pulseAddressUrl, shortenAddress } from '@/lib/currency'
import { explorerAddressUrl } from '@/config/networks'
import type { LiFiQuote } from '@/lib/lifi'
import { lifiRouteLabel } from '@/lib/lifi'

export function MarketPanel({
  chainId,
  input,
  output,
  trade,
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
          const address = await getPulseXPairAddress(client, wrappedAddress(a), wrappedAddress(b))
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
  }, [client, chainId, input, output, network.dexScreenerSlug])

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
        <dl>
          <div>
            <dt>Rate</dt>
            <dd>
              1 {input?.symbol} = {formatPrice(execPrice)} {output?.symbol}
            </dd>
          </div>
          <div>
            <dt>Route</dt>
            <dd>{routeLabel(trade)}</dd>
          </div>
          <div>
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
        BagSwap fee {fee.enabled && fee.recipient ? `${feePercentLabel(fee.bps)} → ${shortenAddress(fee.recipient)}` : 'off'} · slippage {slippage}
      </p>
      {pair ? (
        <iframe title="Market chart" className="chart" src={dexScreenerEmbed(pair, chartSlug)} loading="lazy" referrerPolicy="no-referrer" />
      ) : null}
      <div className="meta">
        <h3>Contracts</h3>
        {chainId === 369 ? (
          <p>
            PulseX V2 router{' '}
            <a href={pulseAddressUrl(PULSEX_V2.router)} target="_blank" rel="noopener noreferrer">
              {shortenAddress(PULSEX_V2.router)}
            </a>
          </p>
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
        .market { padding: 28px; min-height: 420px; }
        .market h2 { margin: 0; font-family: var(--font-display); font-size: 32px; }
        .lede { color: var(--violet); margin: 6px 0 18px; }
        dl { display: grid; gap: 12px; margin: 0 0 16px; }
        dl div { display: flex; justify-content: space-between; gap: 16px; }
        dt { color: var(--text-muted); }
        dd { margin: 0; text-align: right; }
        .fee { color: var(--text-muted); font-size: 13px; }
        .chart { width: 100%; height: 280px; border: 0; border-radius: 16px; margin: 12px 0; }
        .meta h3 { margin: 16px 0 8px; font-size: 14px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-dim); }
      `}</style>
    </aside>
  )
}
