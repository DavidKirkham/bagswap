/**
 * Shared request plumbing for /api/gas-drop/*: dependency wiring from env, JSON replies,
 * client IP and the per-IP limit.
 */
import { createRpcChain } from './gasDropChain.js'
import { configFromEnv, privateKeyFromEnv, type GasDropDeps } from './gasDropService.js'
import { storeFromEnv } from './gasDropStore.js'

let cached: GasDropDeps | null = null

export function depsFromEnv(): GasDropDeps {
  if (cached) return cached
  const config = configFromEnv()
  const privateKey = privateKeyFromEnv()
  const store = storeFromEnv()
  cached = {
    config,
    store,
    operational: config.enabled && privateKey != null && store != null,
    chain: createRpcChain({ privateKey }),
    log: (event, data) => console.log(JSON.stringify({ event, ...data }))
  }
  return cached
}

export function json(body: unknown, status = 200, cache = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' }
  })
}

/** Vercel sets x-real-ip / x-forwarded-for from the connecting client. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for') ?? ''
  return (request.headers.get('x-real-ip') ?? forwarded.split(',')[0] ?? '').trim() || 'unknown'
}

/** Same-site POSTs only; blocks cross-site form posts and other origins' scripts. */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return true // non-browser clients; still rate-limited and fully verified
  try {
    const o = new URL(origin)
    const self = new URL(request.url)
    return o.host === self.host || o.hostname === 'bagswap.me' || o.hostname.endsWith('.bagswap.me')
  } catch {
    return false
  }
}

export async function readTxHash(request: Request): Promise<unknown> {
  try {
    const body = (await request.json()) as { ethTxHash?: unknown }
    return body?.ethTxHash
  } catch {
    return null
  }
}
