import { createConfig, http } from 'wagmi'
import { injected, walletConnect } from 'wagmi/connectors'
import { DEFAULT_RPCS, pulsechain } from './chain'

/**
 * Reown / WalletConnect Cloud project id.
 * Production builds load this from `.env.production`. The fallback keeps WalletConnect
 * enabled if a local `.env` omits the key (the id is a public client identifier).
 */
export const WALLETCONNECT_PROJECT_ID =
  import.meta.env.VITE_WALLETCONNECT_PROJECT_ID?.trim() || 'f726a097917412158d509d6024310b9f'

export const walletConnectConfigured = Boolean(WALLETCONNECT_PROJECT_ID)

const connectors = [
  injected({ shimDisconnect: true }),
  walletConnect({
    projectId: WALLETCONNECT_PROJECT_ID,
    showQrModal: true,
    metadata: {
      name: 'BagSwap',
      description: 'PulseChain DEX interface',
      url: 'https://github.com/DavidKirkham/bagswap',
      icons: ['https://github.com/DavidKirkham/bagswap/raw/main/public/favicon.svg']
    }
  })
]

export const wagmiConfig = createConfig({
  chains: [pulsechain],
  connectors,
  transports: {
    [pulsechain.id]: http(DEFAULT_RPCS[0], {
      batch: true
    })
  },
  ssr: false
})
