import { Link } from 'react-router-dom'
import type { ListedToken } from '@/config/tokens'
import { useRecentSwaps } from '@/hooks/useRecentSwaps'
import { receiptPath } from '@/lib/burnReceipt'
import { formatSwapTime } from '@/lib/recentSwaps'

export function RecentSwaps({ chainId, tokens }: { chainId: number; tokens: ListedToken[] }) {
  const { swaps, loading, error, connected } = useRecentSwaps(chainId, tokens)

  return (
    <aside className="card-kraft recent-swaps">
      <h2>Recent swaps</h2>
      {!connected ? (
        <p className="empty">Connect a wallet to see recent PulseChain swaps from the fee router and PulseX pairs.</p>
      ) : loading && swaps.length === 0 ? (
        <p className="empty">Loading on-chain activity…</p>
      ) : error && swaps.length === 0 ? (
        <p className="empty">{error}</p>
      ) : swaps.length === 0 ? (
        <p className="empty">No recent swaps found for this wallet on this chain.</p>
      ) : (
        <ul>
          {swaps.map((swap) => (
            <li key={swap.hash}>
              <span className="when">{formatSwapTime(swap.at)}</span>
              <span className="pair">{swap.pairSummary}</span>
              <span className="links">
                {swap.source === 'fee-router' ? (
                  <Link to={receiptPath(swap.hash)} title="Burn receipt you can share">
                    Receipt
                  </Link>
                ) : null}
                <a href={swap.explorerUrl} target="_blank" rel="noopener noreferrer">
                  Tx
                </a>
              </span>
            </li>
          ))}
        </ul>
      )}
      <style>{`
        .recent-swaps { padding: 18px 20px; margin-top: 16px; min-width: 0; overflow: hidden; }
        .recent-swaps h2 { margin: 0 0 10px; font-family: var(--font-display); font-size: 20px; }
        .recent-swaps .empty { margin: 0; color: var(--text-muted); font-size: 13px; line-height: 1.45; overflow-wrap: anywhere; }
        .recent-swaps ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
        .recent-swaps li {
          display: grid; grid-template-columns: 88px minmax(0, 1fr) auto; gap: 10px; align-items: center;
          font-size: 13px; padding: 8px 0; border-bottom: 1px solid var(--line);
        }
        .recent-swaps li:last-child { border-bottom: 0; }
        .recent-swaps .when { color: var(--text-dim); font-variant-numeric: tabular-nums; }
        .recent-swaps .pair {
          color: var(--text);
          min-width: 0;
          overflow-wrap: anywhere;
          line-height: 1.35;
        }
        .recent-swaps .links { display: inline-flex; gap: 2px; align-items: center; }
        .recent-swaps a {
          color: var(--accent);
          font-weight: 650;
          min-height: 40px;
          display: inline-flex;
          align-items: center;
          padding: 4px 6px;
        }
        @media (max-width: 480px) {
          .recent-swaps { padding: 14px; }
          .recent-swaps li {
            grid-template-columns: minmax(0, 1fr) auto;
            grid-template-areas: "when tx" "pair tx";
            row-gap: 2px;
          }
          .recent-swaps .when { grid-area: when; }
          .recent-swaps .pair { grid-area: pair; white-space: normal; }
          .recent-swaps .links { grid-area: tx; align-self: center; }
        }
      `}</style>
    </aside>
  )
}
