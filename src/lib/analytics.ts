/**
 * Vercel Web Analytics (cookieless; no consent banner needed).
 *
 * - Web only: skipped in the Electron desktop app (file:// build or the desktop preload bridge)
 *   and in `vite dev`.
 * - Client-side route changes (/swap, /pool, /bridge, /receipt/<tx>, …) are counted by the
 *   injected script, which tracks history.pushState from React Router.
 * - Query strings are dropped before sending, except utm_* campaign tags. Some deep links carry
 *   WalletConnect pairing URIs (?uri= / ?wc=) and swap amounts that must never leave the page.
 */
import { inject, type BeforeSendEvent } from '@vercel/analytics'

type Env = {
  prod: boolean
  protocol: string
  isDesktop: boolean
}

export function shouldTrack(env: Env): boolean {
  if (!env.prod || env.isDesktop) return false
  return env.protocol === 'https:' || env.protocol === 'http:'
}

/** Keep origin + path (+ utm_* tags); drop every other query parameter and the hash. */
export function scrubUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return raw.split(/[?#]/)[0]
  }
  const kept = new URLSearchParams()
  url.searchParams.forEach((value, key) => {
    if (/^utm_(source|medium|campaign|term|content)$/.test(key)) kept.set(key, value.slice(0, 100))
  })
  const qs = kept.toString()
  return `${url.origin}${url.pathname}${qs ? `?${qs}` : ''}`
}

export function scrubEvent(event: BeforeSendEvent): BeforeSendEvent {
  return { ...event, url: scrubUrl(event.url) }
}

export function startAnalytics(): void {
  if (typeof window === 'undefined') return
  const env: Env = {
    prod: import.meta.env.PROD,
    protocol: window.location.protocol,
    isDesktop: Boolean(window.bagswapDesktop?.isDesktop)
  }
  if (!shouldTrack(env)) return
  inject({ mode: 'production', beforeSend: scrubEvent })
}
