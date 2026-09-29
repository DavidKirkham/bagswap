import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { WagmiProvider } from 'wagmi'
import { App } from './App'
import { AppRouter } from './components/AppRouter'
import { wagmiConfig } from './config/wagmi'
import { startAnalytics } from './lib/analytics'
import './styles/global.css'

const queryClient = new QueryClient()

startAnalytics()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <AppRouter>
          <App />
        </AppRouter>
      </QueryClientProvider>
    </WagmiProvider>
  </StrictMode>
)
