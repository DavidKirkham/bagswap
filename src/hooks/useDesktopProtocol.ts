import { useEffect } from 'react'

function walletConnectUriFromProtocol(url: string): string | null {
  if (url.startsWith('wc:')) return url
  try {
    const parsed = new URL(url)
    const nested = parsed.searchParams.get('uri') || parsed.searchParams.get('wc')
    if (nested?.startsWith('wc:')) return nested
  } catch {
    const match = url.match(/wc:[^#\s]+/)
    if (match) return match[0]
  }
  return null
}

/** Forwards Electron bagswap:// and wc: deep links into the WalletConnect client. */
export function useDesktopProtocol() {
  useEffect(() => {
    const api = window.bagswapDesktop
    if (!api?.onProtocolUrl) return
    return api.onProtocolUrl((url) => {
      const uri = walletConnectUriFromProtocol(url)
      if (!uri) return
      window.dispatchEvent(new CustomEvent('bagswap:walletconnect-uri', { detail: uri }))
    })
  }, [])
}
