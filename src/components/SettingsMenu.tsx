import { useState, type CSSProperties } from 'react'
import { getFeeConfig, feePolicyLabel, feePolicyLabelTreasury } from '@/config/fees'
import { pulseAtomicFeeEnabled } from '@/config/feeRouter'
import { lifiAtomicFeeEnabled } from '@/config/feeSkimmer'
import { MAX_DEFAULT_SLIPPAGE_BIPS, MAX_EXPERT_SLIPPAGE_BIPS, useSettings } from '@/hooks/useSettings'
import { shortenAddress } from '@/lib/currency'

const panelStyle: CSSProperties = {
  position: 'fixed',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  width: 'min(380px, calc(100vw - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)))',
  maxHeight:
    'min(90dvh, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 24px), 720px)',
  overflow: 'auto',
  WebkitOverflowScrolling: 'touch',
  backgroundColor: '#000000',
  color: '#ffffff',
  border: '1px solid #333333',
  borderRadius: 16,
  padding: 16,
  paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
  boxShadow: '0 24px 64px rgba(0, 0, 0, 0.85)',
  zIndex: 10000,
  display: 'grid',
  gap: 14,
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(0, 0, 0, 0.72)',
  zIndex: 9999,
}

const fieldBg: CSSProperties = {
  boxSizing: 'border-box',
  border: '1px solid #333333',
  borderRadius: 10,
  backgroundColor: '#111111',
  color: '#ffffff',
  fontSize: 13,
  fontWeight: 650,
}

export function SettingsMenu() {
  const [open, setOpen] = useState(false)
  const { slippageBips, deadlineMinutes, expertMode, unlimitedApproval, customRpc, update } = useSettings()
  const fee = getFeeConfig()
  const pulseAtomic = fee.enabled && pulseAtomicFeeEnabled(369)
  const anyLifiSkimmer = fee.enabled && [1, 56, 137, 8453, 42161, 43114].some((id) => lifiAtomicFeeEnabled(id))

  return (
    <div className="settings">
      <button type="button" className="gear" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        Settings
      </button>
      {open ? (
        <>
          <div
            style={backdropStyle}
            role="presentation"
            onClick={() => setOpen(false)}
          />
          <div
            className="panel"
            role="dialog"
            aria-modal="true"
            aria-label="Swap settings"
            style={panelStyle}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <strong style={{ fontSize: 15 }}>Settings</strong>
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{
                  border: '1px solid #333',
                  background: '#111',
                  color: '#fff',
                  borderRadius: 999,
                  padding: '10px 14px',
                  minHeight: 44,
                  fontWeight: 650,
                  cursor: 'pointer',
                  WebkitTapHighlightColor: 'rgba(34, 211, 238, 0.22)',
                }}
              >
                Close
              </button>
            </div>
            <label style={{ display: 'grid', gap: 8, fontSize: 13, fontWeight: 650 }}>
              Slippage tolerance
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {[10, 50, 100].map((bips) => (
                  <button
                    key={bips}
                    type="button"
                    onClick={() => update({ slippageBips: bips })}
                    style={{
                      ...fieldBg,
                      flex: '1 1 64px',
                      minHeight: 44,
                      height: 44,
                      cursor: 'pointer',
                      backgroundColor: slippageBips === bips ? '#22d3ee' : '#111111',
                      color: slippageBips === bips ? '#041016' : '#ffffff',
                      borderColor: slippageBips === bips ? '#22d3ee' : '#333333',
                      WebkitTapHighlightColor: 'rgba(34, 211, 238, 0.22)',
                    }}
                  >
                    {bips / 100}%
                  </button>
                ))}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    flex: '0 0 76px',
                    minHeight: 44,
                    height: 44,
                    padding: '0 8px',
                    boxSizing: 'border-box',
                    border: '1px solid #333',
                    borderRadius: 10,
                    backgroundColor: '#111111',
                  }}
                >
                  <input
                    inputMode="decimal"
                    aria-label="Custom slippage percent"
                    value={(slippageBips / 100).toString()}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      const maxPct = (expertMode ? MAX_EXPERT_SLIPPAGE_BIPS : MAX_DEFAULT_SLIPPAGE_BIPS) / 100
                      if (Number.isFinite(next) && next >= 0 && next <= maxPct) {
                        update({ slippageBips: Math.round(next * 100) })
                      }
                    }}
                    style={{
                      width: '100%',
                      minWidth: 0,
                      border: 0,
                      padding: 0,
                      background: 'transparent',
                      color: '#ffffff',
                      fontSize: 13,
                      fontWeight: 650,
                      textAlign: 'right',
                    }}
                  />
                  <span aria-hidden="true" style={{ color: '#aaaaaa' }}>
                    %
                  </span>
                </div>
              </div>
            </label>
            <label style={{ display: 'grid', gap: 8, fontSize: 13, fontWeight: 650 }}>
              Transaction deadline
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  inputMode="numeric"
                  aria-label="Transaction deadline in minutes"
                  value={deadlineMinutes}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    if (Number.isFinite(next) && next > 0 && next <= 180) update({ deadlineMinutes: next })
                  }}
                  style={{ ...fieldBg, width: 72, height: 36, padding: '0 10px', textAlign: 'right' }}
                />
                <span style={{ color: '#aaaaaa', fontSize: 13, fontWeight: 500 }}>minutes</span>
              </div>
            </label>
            <p style={{ margin: 0, paddingTop: 12, borderTop: '1px solid #333', fontSize: 13, fontWeight: 650, lineHeight: 1.4 }}>
              {fee.enabled && fee.recipient ? (anyLifiSkimmer && !pulseAtomic ? feePolicyLabelTreasury(fee.bps) : feePolicyLabel(fee.bps)) : fee.warning}
              <small style={{ display: 'block', marginTop: 6, color: '#aaaaaa', fontSize: 12, fontWeight: 400, lineHeight: 1.45 }}>
                PulseChain: 50% buy & burn YBAC, 50% treasury ({fee.recipient ? shortenAddress(fee.recipient) : 'off'}).
                LI.FI chains with a fee skimmer: 100% of the 0.30% to treasury (no burn).
                {pulseAtomic
                  ? ' On PulseChain this is taken inside the swap (one confirmation after approval).'
                  : ''}
                {anyLifiSkimmer
                  ? ' Configured LI.FI chains skim inside the swap via BagSwapFeeSkimmer.'
                  : ' LI.FI chains waive the fee until a skimmer address is set.'}{' '}
                Recipient is baked at build time and cannot be changed in the UI.
              </small>
            </p>
            <label style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-start', gap: 10, fontWeight: 500, lineHeight: 1.4, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={expertMode}
                onChange={(event) => update({ expertMode: event.target.checked })}
                style={{ width: 16, height: 16, marginTop: 2, flex: 'none', accentColor: '#22d3ee' }}
              />
              Expert mode (allows slippage up to {MAX_EXPERT_SLIPPAGE_BIPS / 100}%; still requires typing CONFIRM for ≥15% impact)
            </label>
            <label style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-start', gap: 10, fontWeight: 500, lineHeight: 1.4, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={unlimitedApproval}
                onChange={(event) => update({ unlimitedApproval: event.target.checked })}
                style={{ width: 16, height: 16, marginTop: 2, flex: 'none', accentColor: '#22d3ee' }}
              />
              Unlimited token approvals (dangerous — default is exact allowance)
            </label>
            <label style={{ display: 'grid', gap: 8, fontSize: 13, fontWeight: 650 }}>
              PulseChain RPC override
              <input
                value={customRpc}
                placeholder="https://…"
                onChange={(event) => update({ customRpc: event.target.value })}
                style={{ ...fieldBg, width: '100%', height: 40, padding: '8px 10px', fontWeight: 500 }}
              />
              <small style={{ display: 'block', color: '#aaaaaa', fontSize: 12, fontWeight: 400, lineHeight: 1.45 }}>
                https only (http allowed for localhost). Override is tried last after BagSwap defaults — a bad RPC can still
                lie about quotes if defaults fail. Reload after changing. Only use an RPC you trust.
              </small>
            </label>
          </div>
        </>
      ) : null}
      <style>{`
        header:has(.settings) {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 16px;
          flex-wrap: wrap;
        }
        header:has(.settings) > div:first-child { min-width: 0; flex: 1; }
        .header-actions { display: flex; align-items: stretch; gap: 8px; flex: none; flex-wrap: wrap; }
        .settings { position: relative; flex: none; z-index: 20; }
        .gear {
          border: 1px solid #2a3550;
          background: #1c2438;
          border-radius: 999px;
          padding: 10px 14px;
          min-height: 40px;
          color: var(--text-muted);
          font-size: 13px;
          font-weight: 650;
          line-height: 1;
          white-space: nowrap;
          cursor: pointer;
          -webkit-tap-highlight-color: rgba(34, 211, 238, 0.22);
        }
        @media (max-width: 720px) {
          .gear { min-height: 44px; }
        }
      `}</style>
    </div>
  )
}
