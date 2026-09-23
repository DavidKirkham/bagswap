import { useState } from 'react'
import { getFeeConfig, feePolicyLabel } from '@/config/fees'
import { pulseAtomicFeeEnabled } from '@/config/feeRouter'
import { useSettings } from '@/hooks/useSettings'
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
              <input
                inputMode="decimal"
                value={(slippageBips / 100).toString()}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  if (Number.isFinite(next) && next >= 0 && next <= 50) update({ slippageBips: Math.round(next * 100) })
                }}
              />
            </div>
          </label>
          <label>
            Transaction deadline
            <div className="deadline">
              <input
                inputMode="numeric"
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
                ? ' On PulseChain this is taken inside the swap (one confirmation after approval). Other networks still send the fee first.'
                : ''}{' '}
              Recipient is baked at build time and cannot be changed in the UI.
            </small>
          </p>
          <label className="expert">
            <input type="checkbox" checked={expertMode} onChange={(event) => update({ expertMode: event.target.checked })} />
            Expert mode (still requires typing CONFIRM for ≥15% impact)
          </label>
          <label className="expert">
            <input type="checkbox" checked={unlimitedApproval} onChange={(event) => update({ unlimitedApproval: event.target.checked })} />
            Unlimited token approvals (dangerous — default is exact allowance)
          </label>
          <label>
            PulseChain RPC override
            <input
              value={customRpc}
              placeholder="https://…"
              onChange={(event) => update({ customRpc: event.target.value })}
            />
            <small>Reload the app after changing RPC.</small>
          </label>
        </div>
      ) : null}
      <style>{`
        .settings { position: relative; }
        .gear {
          border: 1px solid var(--line); background: transparent; border-radius: 999px;
          padding: 8px 14px; color: var(--text-muted);
        }
        .panel {
          position: absolute; right: 0; top: calc(100% + 8px); width: 300px;
          background: var(--surface-2); border: 1px solid var(--line); border-radius: 16px; padding: 14px;
          box-shadow: var(--shadow-card); z-index: 8; display: grid; gap: 12px; color: var(--text);
        }
        .panel label { display: grid; gap: 8px; font-size: 13px; }
        .pills { display: flex; gap: 6px; }
        .pills button, .pills input, .deadline input, .panel input[placeholder] {
          border: 1px solid var(--line); border-radius: 10px; background: var(--surface-3); color: var(--text); padding: 6px 8px;
        }
        .pills button.on { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
        .deadline { display: flex; align-items: center; gap: 8px; }
        .expert { display: flex; align-items: flex-start; gap: 8px; }
        .fee-readout { font-size: 12px; margin: 0; }
        .fee-readout small, label small { display: block; color: var(--text-muted); opacity: 0.9; }
      `}</style>
    </div>
  )
}
