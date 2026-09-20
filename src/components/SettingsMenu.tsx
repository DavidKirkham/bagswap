import { useState } from 'react'
import { useSettings } from '@/hooks/useSettings'

export function SettingsMenu() {
  const [open, setOpen] = useState(false)
  const { slippageBips, deadlineMinutes, expertMode, update } = useSettings()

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
          <label className="expert">
            <input type="checkbox" checked={expertMode} onChange={(event) => update({ expertMode: event.target.checked })} />
            Expert mode
          </label>
        </div>
      ) : null}
      <style>{`
        .settings { position: relative; }
        .gear {
          border: 1px solid var(--line-kraft);
          background: transparent;
          border-radius: 999px;
          padding: 8px 14px;
          color: var(--kraft-ink);
        }
        .panel {
          position: absolute;
          right: 0;
          top: calc(100% + 8px);
          width: 280px;
          background: var(--kraft-strong);
          border-radius: 16px;
          padding: 14px;
          box-shadow: var(--shadow-card);
          z-index: 8;
          display: grid;
          gap: 12px;
          color: var(--ink);
        }
        .panel label { display: grid; gap: 8px; font-size: 13px; }
        .pills { display: flex; gap: 6px; }
        .pills button, .pills input, .deadline input {
          border: 1px solid var(--line-kraft);
          border-radius: 10px;
          background: white;
          padding: 6px 8px;
          width: 58px;
        }
        .pills button.on { background: var(--amber); border-color: var(--amber); }
        .deadline { display: flex; align-items: center; gap: 8px; }
        .expert { display: flex; align-items: center; gap: 8px; }
      `}</style>
    </div>
  )
}
