import { useState } from 'react'
import { useAccount, useConnect, useDisconnect, useSwitchChain } from 'wagmi'
import { PULSECHAIN_ID } from '@/config/chain'
import { walletConnectConfigured } from '@/config/wagmi'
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
  const { switchChain, isPending: switching } = useSwitchChain()
  const [open, setOpen] = useState(false)

  const wrongNetwork = isConnected && chainId !== PULSECHAIN_ID

  if (wrongNetwork) {
    return (
      <button type="button" className="cta warn" onClick={() => switchChain({ chainId: PULSECHAIN_ID })} disabled={switching}>
        Switch to PulseChain
      </button>
    )
  }

  if (isConnected && address) {
    return (
      <button type="button" className="cta ghost" onClick={() => disconnect()}>
        {shortenAddress(address)}
      </button>
    )
  }

  return (
    <>
      <button type="button" className="cta" onClick={() => setOpen(true)}>
        Connect wallet
      </button>
      {open ? (
        <div className="modal-backdrop" onClick={() => setOpen(false)} role="presentation">
          <div className="modal card-kraft" onClick={(event) => event.stopPropagation()}>
            <h2>Connect a wallet</h2>
            <p>BagSwap targets PulseChain only (chain id 369).</p>
            <div className="options">
              {connectors.map((connector) => (
                <button
                  key={connector.uid}
                  type="button"
                  onClick={() => {
                    connect({ connector, chainId: PULSECHAIN_ID })
                    setOpen(false)
                  }}
                  disabled={isPending}
                >
                  {connectorLabel(connector.name)}
                </button>
              ))}
            </div>
            {walletConnectConfigured ? (
              <p className="hint">WalletConnect opens a QR code for mobile wallets (MetaMask, Rainbow, Trust, and others).</p>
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
        .cta {
          background: var(--amber);
          color: var(--ink);
          border: 0;
          border-radius: 999px;
          padding: 10px 16px;
          font-weight: 700;
        }
        .cta.ghost {
          background: transparent;
          color: var(--text-cream);
          border: 1px solid var(--line-dark);
        }
        .cta.warn { background: var(--danger); color: white; }
        .modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(9, 7, 5, 0.72);
          display: grid;
          place-items: center;
          z-index: 50;
        }
        .modal { width: min(400px, calc(100% - 32px)); padding: 22px; }
        .modal h2 { margin: 0 0 8px; font-family: var(--font-display); }
        .options { display: grid; gap: 8px; margin: 16px 0; }
        .options button, .close {
          border: 1px solid var(--line-kraft);
          background: white;
          border-radius: 12px;
          padding: 12px;
        }
        .hint, .err { font-size: 13px; }
        .err { color: var(--danger); }
      `}</style>
    </>
  )
}
