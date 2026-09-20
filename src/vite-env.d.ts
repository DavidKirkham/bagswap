/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WALLETCONNECT_PROJECT_ID?: string
  readonly VITE_PULSECHAIN_RPC?: string
  readonly VITE_PULSECHAIN_RPC_FALLBACK?: string
  readonly VITE_TOKEN_LIST_URL?: string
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
  }
}
