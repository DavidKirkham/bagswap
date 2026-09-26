import { NavLink } from 'react-router-dom'
import { BagWordmark } from './BagMark'
import { ChainSwitcher } from './ChainSwitcher'
import { WalletButton } from './WalletButton'

export function Header() {
  return (
    <header className="topbar">
      <NavLink to="/" className="brand">
        <BagWordmark />
      </NavLink>
      <nav aria-label="Primary">
        <NavLink to="/swap">Swap</NavLink>
        <NavLink to="/pool">Pool</NavLink>
        <NavLink to="/explore">Explore</NavLink>
        <NavLink to="/portfolio">Portfolio</NavLink>
        <NavLink to="/bridge">Bridge</NavLink>
      </nav>
      <div className="end">
        <ChainSwitcher />
        <WalletButton />
      </div>
      <style>{`
        .topbar {
          width: min(1180px, calc(100% - 40px));
          margin: 0 auto;
          min-height: var(--header-h);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 18px 0 8px;
          padding-top: max(18px, env(safe-area-inset-top, 0px));
        }
        .brand { text-decoration: none; flex: none; }
        nav {
          display: flex;
          gap: 6px;
          flex-wrap: nowrap;
          min-width: 0;
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
          scrollbar-width: none;
        }
        nav::-webkit-scrollbar { display: none; }
        nav a {
          color: var(--text-muted);
          text-decoration: none;
          padding: 10px 14px;
          border-radius: 999px;
          white-space: nowrap;
          flex: none;
          min-height: 40px;
          display: inline-flex;
          align-items: center;
        }
        nav a.active {
          color: var(--on-accent);
          background: var(--accent);
        }
        .end {
          display: flex;
          gap: 8px;
          align-items: center;
          flex: none;
          min-width: 0;
        }
        @media (max-width: 860px) {
          .topbar {
            width: min(1180px, calc(100% - 24px));
            flex-wrap: wrap;
            row-gap: 10px;
          }
          nav { order: 3; width: 100%; padding-bottom: 2px; }
          .end { margin-left: auto; }
        }
        @media (max-width: 720px) {
          .topbar { width: min(1180px, calc(100% - 16px)); gap: 10px; }
          nav a { min-height: 44px; padding: 12px 14px; }
        }
        @media (max-width: 480px) {
          .topbar { width: calc(100% - 12px); }
          nav { gap: 4px; }
          nav a { padding: 12px 11px; }
        }
      `}</style>
    </header>
  )
}
