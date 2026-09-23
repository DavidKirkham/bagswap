import type { ListedToken } from '@/config/tokens'
import { useRecentSwaps } from '@/hooks/useRecentSwaps'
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
              <a href={swap.explorerUrl} target="_blank" rel="noopener noreferrer">
                Tx
              </a>
            </li>
          ))}
        </ul>
      )}
      <style>{`
        .recent-swaps { padding: 18px 20px; margin-top: 16px; }
        .recent-swaps h2 { margin: 0 0 10px; font-family: var(--font-display); font-size: 20px; }
        .recent-swaps .empty { margin: 0; color: var(--text-muted); font-size: 13px; }
        .recent-swaps ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
        .recent-swaps li {
          display: grid; grid-template-columns: 88px 1fr auto; gap: 10px; align-items: center;
          font-size: 13px; padding: 6px 0; border-bottom: 1px solid var(--line);
        }
        .recent-swaps li:last-child { border-bottom: 0; }
        .recent-swaps .when { color: var(--text-dim); font-variant-numeric: tabular-nums; }
        .recent-swaps .pair { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .recent-swaps a { color: var(--accent); font-weight: 650; }
      `}</style>
    </aside>
  )
}
