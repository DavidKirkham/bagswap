import { useActiveChainId } from '@/hooks/useActiveChain'
import { useEnsureNetwork } from '@/hooks/useEnsureNetwork'

export function WrongNetworkBanner() {
  const { network } = useActiveChainId()
  const { ensureChain, switching, error, walletChainId, isConnected } = useEnsureNetwork()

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
          background: var(--danger-soft, #f4d4c8); color: var(--ink);
          border-radius: 16px; padding: 12px 16px;
        }
        .wrong-net p { margin: 0; flex: 1; }
        .wrong-net button {
          border: 0; border-radius: 999px; padding: 8px 14px;
          background: var(--danger, #b42318); color: white; font-weight: 700;
        }
        .err { color: var(--danger, #b42318); font-size: 13px; }
      `}</style>
    </div>
  )
}
