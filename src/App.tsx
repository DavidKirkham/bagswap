import { Route, Routes } from 'react-router-dom'
import { Header } from './components/Header'
import { PoolPage } from './pages/PoolPage'
import { SwapPage } from './pages/SwapPage'

export function App() {
  return (
    <div className="app-shell">
      <Header />
      <main className="page">
        <Routes>
          <Route path="/" element={<SwapPage />} />
          <Route path="/pool" element={<PoolPage />} />
        </Routes>
      </main>
      <footer className="legal">
        BagSwap is an independent PulseChain interface — not affiliated with Uniswap Labs or PulseX.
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
