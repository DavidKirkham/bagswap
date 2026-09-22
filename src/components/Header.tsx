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
      <nav>
        <NavLink to="/" end>
          Swap
        </NavLink>
        <NavLink to="/pool">Pool</NavLink>
        <NavLink to="/explore">Explore</NavLink>
        <NavLink to="/portfolio">Portfolio</NavLink>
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
        }
        .brand { text-decoration: none; }
        nav { display: flex; gap: 6px; flex-wrap: wrap; }
        nav a {
          color: var(--text-muted);
          text-decoration: none;
          padding: 8px 12px;
          border-radius: 999px;
        }
        nav a.active {
          color: var(--ink);
          background: var(--kraft);
        }
        .end { display: flex; gap: 8px; align-items: center; }
        @media (max-width: 860px) {
          .topbar { width: min(1180px, calc(100% - 24px)); flex-wrap: wrap; }
        }
      `}</style>
    </header>
  )
}
