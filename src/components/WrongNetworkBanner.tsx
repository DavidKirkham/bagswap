import { useLocation } from 'react-router-dom'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useEnsureNetwork } from '@/hooks/useEnsureNetwork'
import { isBridgePath } from '@/lib/bridgeRoute'

export function WrongNetworkBanner() {
  const { network } = useActiveChainId()
  const { ensureChain, switching, error, walletChainId, isConnected } = useEnsureNetwork()
  const { pathname } = useLocation()

  // The Bridge tab runs on Ethereum and shows its own switch prompt.
  if (isBridgePath(pathname)) return null
  if (!isConnected || walletChainId == null || walletChainId === network.id) return null

  return (
    <div className="wrong-net" role="status">
      <p>
        Wallet is on chain {walletChainId}. BagSwap is quoting <strong>{network.name}</strong> ({network.id}) —
        quotes never mix across chains.
      </p>
      <button type="button" disabled={switching} onClick={() => void ensureChain(network)}>
        {switching ? 'Switching…' : `Switch wallet to ${network.name}`}
      </button>
      {error ? <span className="err">{error}</span> : null}
      <style>{`
        .wrong-net {
          width: min(1180px, calc(100% - 40px));
          margin: 0 auto 16px;
          display: flex; flex-wrap: wrap; gap: 12px; align-items: center;
          background: var(--danger-soft); color: var(--text);
          border-radius: 16px; padding: 12px 16px;
        }
        .wrong-net p { margin: 0; flex: 1 1 180px; min-width: 0; overflow-wrap: anywhere; }
        .wrong-net button {
          border: 0; border-radius: 999px; padding: 10px 14px;
          min-height: 44px;
          background: var(--danger); color: var(--on-accent); font-weight: 700;
        }
        .err { color: var(--danger); font-size: 13px; overflow-wrap: anywhere; }
        @media (max-width: 720px) {
          .wrong-net { width: min(1180px, calc(100% - 16px)); }
        }
        @media (max-width: 480px) {
          .wrong-net { width: calc(100% - 12px); }
        }
      `}</style>
    </div>
  )
}
