import { Route, Routes } from 'react-router-dom'
import { Header } from './components/Header'
import { WrongNetworkBanner } from './components/WrongNetworkBanner'
import { useDesktopProtocol } from './hooks/useDesktopProtocol'
import { ExplorePage } from './pages/ExplorePage'
import { PoolPage } from './pages/PoolPage'
import { PortfolioPage } from './pages/PortfolioPage'
import { SwapPage } from './pages/SwapPage'

export function App() {
  useDesktopProtocol()
  return (
    <div className="app-shell">
      <Header />
      <WrongNetworkBanner />
      <main className="page">
        <Routes>
          <Route path="/" element={<SwapPage />} />
          <Route path="/pool" element={<PoolPage />} />
          <Route path="/explore" element={<ExplorePage />} />
          <Route path="/portfolio" element={<PortfolioPage />} />
        </Routes>
      </main>
      <footer className="legal">
        BagSwap is unaudited independent software — not affiliated with Uniswap Labs, PulseX, LI.FI, or Switch. Nothing is
        unhackable. Review wallet prompts and <a href="#/">use at your own risk</a>.
      </footer>
      <style>{`
        .legal {
          width: min(1180px, calc(100% - 40px));
          margin: 0 auto 28px;
          color: var(--text-dim);
          font-size: 13px;
        }
      `}</style>
    </div>
  )
}
