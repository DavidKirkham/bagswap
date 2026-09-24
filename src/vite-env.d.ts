/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WALLETCONNECT_PROJECT_ID?: string
  readonly VITE_PULSECHAIN_RPC?: string
  readonly VITE_PULSECHAIN_RPC_FALLBACK?: string
  readonly VITE_TOKEN_LIST_URL?: string
  readonly VITE_FEE_RECIPIENT?: string
  readonly VITE_FEE_BPS?: string
  readonly VITE_FEE_ROUTER?: string
  readonly VITE_FEE_SKIMMERS?: string
  readonly VITE_FEE_SKIMMER_1?: string
  readonly VITE_FEE_SKIMMER_56?: string
  readonly VITE_FEE_SKIMMER_137?: string
  readonly VITE_FEE_SKIMMER_8453?: string
  readonly VITE_FEE_SKIMMER_42161?: string
  readonly VITE_FEE_SKIMMER_43114?: string
  readonly VITE_LIFI_API_URL?: string
  readonly VITE_LIFI_API_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

interface Window {
  bagswapDesktop?: {
    isDesktop: boolean
    platform: string
    protocol?: string
    onProtocolUrl?: (callback: (url: string) => void) => () => void
    switchApiFetch?: (
      path: string,
      init?: { method?: string; body?: string; headers?: Record<string, string> }
    ) => Promise<{ ok: boolean; status: number; text: string }>
  }
}
