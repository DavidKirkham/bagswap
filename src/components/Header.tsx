import { NavLink } from 'react-router-dom'
import { BagWordmark } from './BagMark'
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
      </nav>
      <WalletButton />
      <style>{`
        .topbar {
          width: min(1180px, calc(100% - 40px));
          margin: 0 auto;
          min-height: var(--header-h);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 20px;
          padding: 18px 0 8px;
        }
        .brand { text-decoration: none; }
        nav { display: flex; gap: 8px; }
        nav a {
          color: var(--text-muted);
          text-decoration: none;
          padding: 8px 14px;
          border-radius: 999px;
        }
        nav a.active {
          color: var(--ink);
          background: var(--kraft);
        }
        @media (max-width: 720px) {
          .topbar { width: min(1180px, calc(100% - 24px)); flex-wrap: wrap; }
        }
      `}</style>
    </header>
  )
}
