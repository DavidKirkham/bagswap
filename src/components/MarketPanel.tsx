import { CurrencyAmount, Percent } from '@uniswap/sdk-core'
import { PULSEX_V2, PULSECHAIN_ID } from '@/config/chain'
import type { ListedToken } from '@/config/tokens'
import { formatAmount, formatPercent, formatPrice } from '@/lib/format'
import { routeLabel, type BagTrade } from '@/lib/quotes'
import { wrapKind } from '@/lib/swap'
import { explorerAddressUrl, shortenAddress } from '@/lib/currency'

export function MarketPanel({
  input,
  output,
  trade,
  loading,
  error,
  slippageBips,
  wrap
}: {
  input?: ListedToken
  output?: ListedToken
  trade?: BagTrade
  loading?: boolean
  error?: string | null
  slippageBips: number
  wrap?: ReturnType<typeof wrapKind>
}) {
  const slippage = `${(slippageBips / 100).toFixed(2)}%`
  const minOut =
    trade &&
    trade.minimumAmountOut(new Percent(slippageBips, 10_000))
  const execPrice = trade?.executionPrice

  return (
    <aside className="card-dark market">
      <h2>Market</h2>
      <p className="lede">PulseChain · chain id {PULSECHAIN_ID}</p>
      {wrap ? (
        <p>This is a wrap / unwrap against WPLS. No PulseX hop is required.</p>
      ) : loading ? (
        <p>Finding a PulseX V2 route…</p>
      ) : trade ? (
        <dl>
          <div>
            <dt>Rate</dt>
            <dd>
              1 {input?.symbol} = {formatPrice(execPrice)} {output?.symbol}
            </dd>
          </div>
          <div>
            <dt>Inverse</dt>
            <dd>
              1 {output?.symbol} = {formatPrice(execPrice?.invert())} {input?.symbol}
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
          <div>
            <dt>LP fee</dt>
            <dd>PulseX V2 pair quote (0.30% Uniswap-compatible fee math)</dd>
          </div>
        </dl>
      ) : (
        <p>{error ?? 'Enter an amount to quote a PulseX V2 route.'}</p>
      )}
      <div className="meta">
        <h3>Contracts</h3>
        <p>
          Router{' '}
          <a href={explorerAddressUrl(PULSEX_V2.router)} target="_blank" rel="noreferrer">
            {shortenAddress(PULSEX_V2.router)}
          </a>
        </p>
        <p>
          Factory{' '}
          <a href={explorerAddressUrl(PULSEX_V2.factory)} target="_blank" rel="noreferrer">
            {shortenAddress(PULSEX_V2.factory)}
          </a>
        </p>
        {input && !input.isNative ? (
          <p>
            {input.symbol}{' '}
            <a href={explorerAddressUrl(input.address)} target="_blank" rel="noreferrer">
              {shortenAddress(input.address)}
            </a>
          </p>
        ) : null}
        {output && !output.isNative ? (
          <p>
            {output.symbol}{' '}
            <a href={explorerAddressUrl(output.address)} target="_blank" rel="noreferrer">
              {shortenAddress(output.address)}
            </a>
          </p>
        ) : null}
        <p className="tiny">Routing uses PulseX V2 pairs only. V1 is documented but unused (fee bug).</p>
      </div>
      <style>{`
        .market { padding: 28px; min-height: 420px; }
        .market h2 {
          margin: 0;
          font-family: var(--font-display);
          font-size: 32px;
        }
        .lede { color: var(--amber); margin: 6px 0 18px; }
        dl { display: grid; gap: 12px; margin: 0 0 24px; }
        dl div { display: flex; justify-content: space-between; gap: 16px; }
        dt { color: var(--text-muted); }
        dd { margin: 0; text-align: right; }
        .meta h3 { margin: 0 0 8px; font-size: 14px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-dim); }
        .meta p { margin: 6px 0; }
        .tiny { color: var(--text-dim); font-size: 12px; }
      `}</style>
      <span className="sr-only">{slippage}</span>
    </aside>
  )
}
