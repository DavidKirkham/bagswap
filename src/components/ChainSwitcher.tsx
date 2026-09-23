import { useMemo, useState } from 'react'
import { NETWORKS, type BagNetwork } from '@/config/networks'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useEnsureNetwork } from '@/hooks/useEnsureNetwork'

const FAV_KEY = 'bagswap.chain.favorites'

function readFavs(): number[] {
  try {
    const raw = localStorage.getItem(FAV_KEY)
    const parsed = raw ? (JSON.parse(raw) as number[]) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function ChainSwitcher() {
  const { chainId, network, setChainId } = useActiveChainId()
  const { ensureChain, addChain, error } = useEnsureNetwork()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [favs, setFavs] = useState<number[]>(readFavs)
  const [adding, setAdding] = useState<number | null>(null)
  const [addError, setAddError] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = [...NETWORKS].sort((a, b) => {
      const af = favs.includes(a.id) || a.featured ? 0 : 1
      const bf = favs.includes(b.id) || b.featured ? 0 : 1
      if (af !== bf) return af - bf
      return a.name.localeCompare(b.name)
    })
    if (!q) return list
    return list.filter(
      (net) =>
        net.name.toLowerCase().includes(q) ||
        net.nativeSymbol.toLowerCase().includes(q) ||
        String(net.id) === q ||
        net.key.toLowerCase().includes(q)
    )
  }, [query, favs])

  async function pick(net: BagNetwork) {
    setChainId(net.id)
    await ensureChain(net)
    setOpen(false)
  }

  async function addToWallet(net: BagNetwork, event: React.MouseEvent) {
    event.stopPropagation()
    setAddError(null)
    setAdding(net.id)
    try {
      await addChain(net)
    } catch (err) {
      setAddError(err instanceof Error ? err.message : `Could not add ${net.name}`)
    } finally {
      setAdding(null)
    }
  }

  function toggleFav(id: number, event: React.MouseEvent) {
    event.stopPropagation()
    const next = favs.includes(id) ? favs.filter((item) => item !== id) : [id, ...favs]
    setFavs(next)
    localStorage.setItem(FAV_KEY, JSON.stringify(next))
  }

  return (
    <>
      <button type="button" className="chain-btn" onClick={() => setOpen(true)} title={`${network.name} (${network.id})`}>
        <span className="dot" />
        <span className="chain-name">{network.name}</span>
        <small>{network.id}</small>
      </button>
      {open ? (
        <div className="modal-backdrop" onClick={() => setOpen(false)} role="presentation">
          <div className="modal card-kraft chain-modal" onClick={(event) => event.stopPropagation()}>
            <h2>Select a network</h2>
            <p className="hint">
              {NETWORKS.length} EVM chains. PulseChain (369) is first-class. Search by name or chain id. Add to wallet
              sends wallet_addEthereumChain with RPC, explorer, and native currency.
            </p>
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search Ethereum, Base, 369…"
            />
            <div className="chain-list">
              {filtered.map((net) => (
                <button type="button" key={net.id} className={net.id === chainId ? 'on' : ''} onClick={() => void pick(net)}>
                  <span>
                    <strong>{net.name}</strong>
                    <em>
                      {net.id} · {net.nativeSymbol}
                      {net.swapBackend === 'pulsex-v2'
                        ? ' · PulseX V2'
                        : net.swapBackend === 'lifi'
                          ? ' · aggregator'
                          : ' · network only'}
                      {net.limitOrders === 'switch' ? ' · limits' : ''}
                    </em>
                  </span>
                  <span className="row-actions">
                    <span
                      className="add"
                      onClick={(event) => void addToWallet(net, event)}
                      title="Add to wallet"
                      role="presentation"
                    >
                      {adding === net.id ? '…' : 'Add'}
                    </span>
                    <span
                      className={`star ${favs.includes(net.id) ? 'lit' : ''}`}
                      onClick={(event) => toggleFav(net.id, event)}
                      role="presentation"
                    >
                      ★
                    </span>
                  </span>
                </button>
              ))}
            </div>
            {error || addError ? <p className="err">{error || addError}</p> : null}
            <button type="button" className="close" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
      <style>{`
        .chain-btn {
          display: flex; align-items: center; gap: 8px;
          border: 1px solid var(--line); background: transparent; color: var(--text);
          border-radius: 999px; padding: 10px 12px; min-height: 44px; font-weight: 600;
          max-width: min(180px, 42vw);
        }
        .chain-btn .chain-name {
          overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
        }
        .chain-btn small { color: var(--text-dim); font-weight: 500; flex: none; }
        .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); flex: none; }
        .chain-modal {
          width: min(460px, calc(100% - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)));
          max-height: min(80dvh, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 24px), 640px);
          display: flex; flex-direction: column; gap: 12px; padding: 20px;
        }
        .chain-modal input {
          border: 1px solid var(--line); border-radius: 12px; padding: 12px;
          min-height: 44px; background: var(--surface-2); color: var(--text);
        }
        .chain-list { overflow: auto; display: flex; flex-direction: column; gap: 4px; -webkit-overflow-scrolling: touch; }
        .chain-list button {
          display: flex; justify-content: space-between; align-items: center; gap: 8px;
          border: 0; background: transparent; text-align: left; padding: 12px; min-height: 52px;
          border-radius: 12px; color: inherit;
        }
        .chain-list button.on, .chain-list button:hover, .chain-list button:focus-visible { background: var(--accent-soft); }
        .chain-list strong, .chain-list em { display: block; }
        .chain-list em { font-style: normal; font-size: 12px; color: var(--text-muted); opacity: 0.9; overflow-wrap: anywhere; }
        .row-actions { display: flex; align-items: center; gap: 8px; flex: none; }
        .add {
          font-size: 12px; font-weight: 700; color: var(--accent);
          padding: 8px; min-height: 40px; display: inline-flex; align-items: center;
        }
        .star {
          border: 0; background: transparent; color: var(--text-dim);
          padding: 8px; min-width: 40px; min-height: 40px; display: inline-flex; align-items: center; justify-content: center;
        }
        .star.lit { color: var(--accent); }
        .hint { margin: 0; font-size: 13px; color: var(--text-muted); overflow-wrap: anywhere; }
        .err { color: var(--danger); font-size: 13px; overflow-wrap: anywhere; }
        .close {
          border: 1px solid var(--line); background: var(--surface-2); color: var(--text);
          border-radius: 12px; padding: 12px; min-height: 48px;
        }
        @media (max-width: 480px) {
          .chain-btn { max-width: min(140px, 38vw); padding: 10px; }
          .chain-btn small { display: none; }
        }
      `}</style>
    </>
  )
}
