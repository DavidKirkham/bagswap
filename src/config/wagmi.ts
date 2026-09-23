import { createConfig, fallback, http } from 'wagmi'
import { injected, walletConnect } from 'wagmi/connectors'
import { VIEM_CHAINS } from './networks'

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
      description: 'Multi-chain DEX interface',
      url: 'https://bagswap.me',
      icons: ['https://bagswap.me/favicon.svg']
    }
  })
]

function rpcOverrides(): Record<string, string> {
  try {
    const raw = localStorage.getItem('bagswap.settings')
    if (!raw) return {}
    const parsed = JSON.parse(raw) as { rpcOverrides?: Record<string, string>; customRpc?: string }
    const map = { ...(parsed.rpcOverrides ?? {}) }
    if (parsed.customRpc) map['369'] = parsed.customRpc
    return map
  } catch {
    return {}
  }
}

const overrides = typeof localStorage === 'undefined' ? {} : rpcOverrides()

const transports = Object.fromEntries(
  VIEM_CHAINS.map((chain) => {
    const override = overrides[String(chain.id)]
    // Built-in RPCs first; custom override is last so a hostile/localStorage RPC cannot
    // solely MITM quotes unless every default endpoint fails (audit M2).
    const urls = [
      ...(chain.rpcUrls.default.http ?? []),
      override
    ].filter((value, index, list): value is string => Boolean(value) && list.indexOf(value) === index)
    return [
      chain.id,
      fallback(
        urls.map((url) => http(url, { batch: true, timeout: 12_000 })),
        { rank: false }
      )
    ]
  })
)

export const wagmiConfig = createConfig({
  chains: VIEM_CHAINS,
  connectors,
  transports,
  ssr: false
})
