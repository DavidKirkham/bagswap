import { useState } from 'react'
import { getFeeConfig, feePolicyLabel } from '@/config/fees'
import { pulseAtomicFeeEnabled } from '@/config/feeRouter'
import { MAX_DEFAULT_SLIPPAGE_BIPS, MAX_EXPERT_SLIPPAGE_BIPS, useSettings } from '@/hooks/useSettings'
import { shortenAddress } from '@/lib/currency'

export function SettingsMenu() {
  const [open, setOpen] = useState(false)
  const { slippageBips, deadlineMinutes, expertMode, unlimitedApproval, customRpc, update } = useSettings()
  const fee = getFeeConfig()
  const atomicFee = fee.enabled && pulseAtomicFeeEnabled(369)

  return (
    <div className="settings">
      <button type="button" className="gear" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        Settings
      </button>
      {open ? (
        <div className="panel">
          <label>
            Slippage tolerance
            <div className="pills">
              {[10, 50, 100].map((bips) => (
                <button key={bips} type="button" className={slippageBips === bips ? 'on' : ''} onClick={() => update({ slippageBips: bips })}>
                  {bips / 100}%
                </button>
              ))}
              <div className="slip-custom">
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
                />
                <span aria-hidden="true">%</span>
              </div>
            </div>
          </label>
          <label>
            Transaction deadline
            <div className="deadline">
              <input
                inputMode="numeric"
                aria-label="Transaction deadline in minutes"
                value={deadlineMinutes}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  if (Number.isFinite(next) && next > 0 && next <= 180) update({ deadlineMinutes: next })
                }}
              />
              <span>minutes</span>
            </div>
          </label>
          <p className="fee-readout">
            {fee.enabled && fee.recipient ? feePolicyLabel(fee.bps) : fee.warning}
            <small>
              50% buy &amp; burn YBAC to the dead address, 50% treasury ({fee.recipient ? shortenAddress(fee.recipient) : 'off'}).
              {atomicFee
                ? ' On PulseChain this is taken inside the swap (one confirmation after approval). Aggregator networks waive the BagSwap fee.'
                : ''}{' '}
              Recipient is baked at build time and cannot be changed in the UI.
            </small>
          </p>
          <label className="expert">
            <input type="checkbox" checked={expertMode} onChange={(event) => update({ expertMode: event.target.checked })} />
            Expert mode (allows slippage up to {MAX_EXPERT_SLIPPAGE_BIPS / 100}%; still requires typing CONFIRM for ≥15% impact)
          </label>
          <label className="expert">
            <input type="checkbox" checked={unlimitedApproval} onChange={(event) => update({ unlimitedApproval: event.target.checked })} />
            Unlimited token approvals (dangerous — default is exact allowance)
          </label>
          <label className="rpc">
            PulseChain RPC override
            <input
              className="rpc-input"
              value={customRpc}
              placeholder="https://…"
              onChange={(event) => update({ customRpc: event.target.value })}
            />
            <small>
              https only (http allowed for localhost). Override is tried last after BagSwap defaults — a bad RPC can still
              lie about quotes if defaults fail. Reload after changing. Only use an RPC you trust.
            </small>
          </label>
        </div>
      ) : null}
      <style>{`
        header:has(.settings) {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 16px;
        }
        header:has(.settings) > div:first-child { min-width: 0; flex: 1; }
        .header-actions { display: flex; align-items: flex-start; gap: 8px; flex: none; }
        .settings { position: relative; flex: none; z-index: 20; }
        .gear {
          border: 1px solid var(--line);
          background: var(--surface-2);
          border-radius: 999px;
          padding: 8px 14px;
          color: var(--text-muted);
          font-size: 13px;
          font-weight: 650;
          line-height: 1;
          white-space: nowrap;
        }
        .settings .panel {
          position: absolute;
          right: 0;
          top: calc(100% + 8px);
          width: min(340px, 100%);
          max-height: min(70dvh, 540px);
          overflow: auto;
          overscroll-behavior: contain;
          background: var(--surface-2);
          border: 1px solid var(--line);
          border-radius: 16px;
          padding: 16px;
          box-shadow: var(--shadow-card);
          z-index: 30;
          display: grid;
          gap: 14px;
          color: var(--text);
        }
        .settings .panel label {
          display: grid;
          gap: 8px;
          font-size: 13px;
          font-weight: 650;
          line-height: 1.3;
        }
        .pills {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .pills button,
        .deadline input,
        .settings .rpc-input {
          box-sizing: border-box;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--surface-3);
          color: var(--text);
          font-size: 13px;
          font-weight: 650;
        }
        .pills button {
          flex: 1 1 0;
          min-width: 0;
          height: 36px;
          padding: 0 8px;
        }
        .pills button.on { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
        .slip-custom {
          display: flex;
          align-items: center;
          gap: 4px;
          flex: 0 0 76px;
          width: 76px;
          height: 36px;
          padding: 0 8px;
          box-sizing: border-box;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--surface-3);
        }
        .slip-custom input {
          width: 100%;
          min-width: 0;
          border: 0;
          padding: 0;
          background: transparent;
          color: var(--text);
          font-size: 13px;
          font-weight: 650;
          text-align: right;
        }
        .slip-custom span { color: var(--text-muted); font-size: 13px; font-weight: 650; }
        .deadline { display: flex; align-items: center; gap: 8px; }
        .deadline input {
          width: 72px;
          height: 36px;
          padding: 0 10px;
          text-align: right;
        }
        .deadline span { color: var(--text-muted); font-size: 13px; font-weight: 500; }
        .settings .panel label.expert {
          display: flex;
          flex-direction: row;
          align-items: flex-start;
          gap: 10px;
          font-weight: 500;
          line-height: 1.4;
        }
        .settings .panel label.expert input {
          width: 16px;
          height: 16px;
          margin: 2px 0 0;
          flex: none;
          accent-color: var(--accent);
        }
        .fee-readout {
          margin: 0;
          padding-top: 12px;
          border-top: 1px solid var(--line);
          font-size: 13px;
          font-weight: 650;
          line-height: 1.4;
        }
        .fee-readout small, .settings .panel label small {
          display: block;
          margin-top: 6px;
          color: var(--text-muted);
          font-size: 12px;
          font-weight: 400;
          line-height: 1.45;
        }
        .settings .rpc-input {
          width: 100%;
          height: 40px;
          padding: 8px 10px;
          font-weight: 500;
        }
        @media (max-width: 720px) {
          .settings .panel {
            position: fixed;
            left: 10px;
            right: 10px;
            bottom: 10px;
            top: auto;
            width: auto;
            max-height: min(560px, 62dvh);
          }
          .pills { flex-wrap: wrap; }
          .pills button { flex: 1 1 64px; }
        }
      `}</style>
    </div>
  )
}
