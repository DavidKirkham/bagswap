import { useEffect } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Header } from './components/Header'
import { RouteErrorBoundary } from './components/RouteErrorBoundary'
import { SiteFooter } from './components/SiteFooter'
import { WrongNetworkBanner } from './components/WrongNetworkBanner'
import { isFileProtocol } from './components/AppRouter'
import { useDesktopProtocol } from './hooks/useDesktopProtocol'
import { BridgePage } from './pages/BridgePage'
import { ExplorePage } from './pages/ExplorePage'
import { LandingPage } from './pages/LandingPage'
import { PoolPage } from './pages/PoolPage'
import { PortfolioPage } from './pages/PortfolioPage'
import { ReceiptPage } from './pages/ReceiptPage'
import { SwapPage } from './pages/SwapPage'
import './styles/landing.css'

function HashPathRedirect() {
  const navigate = useNavigate()
  const location = useLocation()
  useEffect(() => {
    if (isFileProtocol()) return
    const hash = window.location.hash
    if (!hash.startsWith('#/')) return
    const next = hash.slice(1) || '/'
    if (next !== location.pathname + location.search) {
      navigate(next, { replace: true })
    }
  }, [navigate, location.pathname, location.search])
  return null
}

function DexShell() {
  return (
    <div className="app-shell">
      <Header />
      <WrongNetworkBanner />
      <main className="page">
        <RouteErrorBoundary>
          <Outlet />
        </RouteErrorBoundary>
      </main>
      <SiteFooter compact />
    </div>
  )
}

export function App() {
  useDesktopProtocol()
  return (
    <>
      <HashPathRedirect />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/app" element={<Navigate to="/swap" replace />} />
        <Route element={<DexShell />}>
          <Route path="/swap" element={<SwapPage />} />
          <Route path="/pool" element={<PoolPage />} />
          <Route path="/explore" element={<ExplorePage />} />
          <Route path="/portfolio" element={<PortfolioPage />} />
          <Route path="/bridge" element={<BridgePage />} />
          <Route path="/receipt/:tx" element={<ReceiptPage />} />
        </Route>
      </Routes>
    </>
  )
}
