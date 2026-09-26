import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAccount, useConnect, useDisconnect } from 'wagmi'
import { getNetwork } from '@/config/networks'
import { walletConnectConfigured } from '@/config/wagmi'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useEnsureNetwork } from '@/hooks/useEnsureNetwork'
import { bridgeDirectionFromSearch, bridgeSourceChainId, isBridgePath } from '@/lib/bridgeRoute'
import { shortenAddress } from '@/lib/currency'

function connectorLabel(name: string): string {
  if (name === 'Injected') return 'Browser wallet'
  if (name === 'WalletConnect') return 'WalletConnect'
  return name
}

export function WalletButton() {
  const { address, isConnected, chainId } = useAccount()
  const { connect, connectors, isPending, error } = useConnect()
  const { disconnect } = useDisconnect()
  const { network: activeNetwork } = useActiveChainId()
  const { pathname, search } = useLocation()
  // Bridge transfers start on their source chain (Ethereum, or PulseChain for ?from=pulsechain);
  // every other tab follows the active chain.
  const network = isBridgePath(pathname) ? getNetwork(bridgeSourceChainId(bridgeDirectionFromSearch(search))) : activeNetwork
  const { ensureChain, switching } = useEnsureNetwork()
  const [open, setOpen] = useState(false)

  const wrongNetwork = isConnected && chainId !== network.id

  return (
    <>
      {wrongNetwork ? (
        <button type="button" className="cta warn" onClick={() => void ensureChain(network)} disabled={switching}>
          Switch to {network.name}
        </button>
      ) : isConnected && address ? (
        <button type="button" className="cta ghost" onClick={() => disconnect()}>
          {shortenAddress(address)}
        </button>
      ) : (
        <button type="button" className="cta" onClick={() => setOpen(true)}>
          Connect wallet
        </button>
      )}
      {!isConnected && open ? (
        <div className="modal-backdrop" onClick={() => setOpen(false)} role="presentation">
          <div className="modal card-kraft" onClick={(event) => event.stopPropagation()}>
            <h2>Connect a wallet</h2>
            <p>
              Injected browser wallets and WalletConnect. Default network in the app is {network.name} (chain {network.id}
              ).
            </p>
            <div className="options">
              {connectors.map((connector) => (
                <button
                  key={connector.uid}
                  type="button"
                  onClick={() => {
                    connect({ connector, chainId: network.id })
                    setOpen(false)
                  }}
                  disabled={isPending}
                >
                  {connectorLabel(connector.name)}
                </button>
              ))}
            </div>
            {walletConnectConfigured ? (
              <p className="hint">WalletConnect opens a QR code for mobile wallets.</p>
            ) : (
              <p className="hint">WalletConnect is disabled until you set VITE_WALLETCONNECT_PROJECT_ID.</p>
            )}
            {error ? <p className="err">{error.message}</p> : null}
            <button type="button" className="close" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
      <style>{`
        button.cta {
          background: var(--accent);
          color: var(--on-accent);
          border: 0;
          border-radius: 999px;
          padding: 10px 16px;
          min-height: 44px;
          font-weight: 700;
          white-space: nowrap;
        }
        button.cta.ghost {
          background: var(--surface-2);
          color: var(--text);
          border: 1px solid var(--line);
        }
        button.cta.warn { background: var(--danger); color: var(--on-accent); }
        .modal-backdrop {
          position: fixed;
          inset: 0;
          padding: max(16px, env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 0px)) max(16px, env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px));
          background: rgba(8, 14, 24, 0.78);
          display: grid;
          place-items: center;
          z-index: 50;
        }
        .modal {
          width: min(400px, 100%);
          max-height: min(90dvh, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 24px));
          overflow: auto;
          padding: 22px;
        }
        .modal h2 { margin: 0 0 8px; font-family: var(--font-display); }
        .options { display: grid; gap: 8px; margin: 16px 0; }
        .options button, .close {
          border: 1px solid var(--line);
          background: var(--surface-2);
          color: var(--text);
          border-radius: 12px;
          padding: 14px;
          min-height: 48px;
        }
        .hint, .err { font-size: 13px; overflow-wrap: anywhere; }
        .err { color: var(--danger); }
        @media (max-width: 480px) {
          button.cta { padding: 10px 12px; font-size: 13px; }
        }
      `}</style>
    </>
  )
}
