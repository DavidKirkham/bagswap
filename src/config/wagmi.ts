import { createConfig, http } from 'wagmi'
import { injected, walletConnect } from 'wagmi/connectors'
import { DEFAULT_RPCS, pulsechain } from './chain'

const projectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID?.trim()

const connectors = [
  injected({ shimDisconnect: true }),
  ...(projectId
    ? [
        walletConnect({
          projectId,
          showQrModal: true,
          metadata: {
            name: 'BagSwap',
            description: 'PulseChain DEX interface',
            url: 'https://github.com/DavidKirkham/bagswap',
            icons: []
          }
        })
      ]
    : [])
]

export const walletConnectConfigured = Boolean(projectId)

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
