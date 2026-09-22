import { SWITCH_API_NETWORK, SWITCH_API_UPSTREAM } from '@/config/switch'

export type LimitOrderStatus = 'ACTIVE' | 'FILLED' | 'CANCELLED' | 'EXPIRED'

export type LimitOrderRecord = {
  id: string
  maker: string
  recipient: string
  tokenIn: string
  tokenOut: string
  amountIn: string
  minAmountOut: string
  deadline: number
  nonce: number | string
  feeOnOutput: boolean
  unwrapOutput: boolean
  partnerAddress?: string
  limitOrderContract: string
  signature?: string
  pairKey?: string
  status: LimitOrderStatus
  createdAt?: string
  updatedAt?: string
  filledTxHash?: string | null
  filler?: string | null
  filledAmountIn?: string | null
  orderType?: string
  contractVersion?: string
  sourceContract?: string
}

export type LimitOrderConfig = {
  limitOrderContract: `0x${string}`
  limitOrderRouter: `0x${string}`
  plsFlowContract: `0x${string}`
  eip712Domain: {
    name: string
    version: string
    chainId: number
    verifyingContract: `0x${string}`
  }
  allLimitOrderContracts?: string[]
  allPlsFlowContracts?: string[]
}

export type SignedLimitOrderBody = {
  maker: string
  tokenIn: string
  tokenOut: string
  amountIn: string
  minAmountOut: string
  deadline: number
  nonce: number
  feeOnOutput: boolean
  recipient: string
  unwrapOutput: boolean
  partnerAddress: string
  limitOrderContract: string
  signature: `0x${string}`
}

type SwitchFetchInit = {
  method?: string
  body?: string
  headers?: Record<string, string>
}

type SwitchFetchResult = {
  ok: boolean
  status: number
  text: string
}

function withNetwork(path: string): string {
  const join = path.includes('?') ? '&' : '?'
  if (path.includes('network=')) return path
  return `${path}${join}network=${SWITCH_API_NETWORK}`
}

/**
 * Browser-safe Switch API access.
 * quote.switch.win CORS-allows switch.win only, so BagSwap uses:
 *  - Electron IPC (file:// desktop)
 *  - same-origin `/switch-api` proxy (Vite / Vercel / Netlify / Cloudflare)
 */
async function switchFetch(path: string, init: SwitchFetchInit = {}): Promise<SwitchFetchResult> {
  const relative = withNetwork(path.startsWith('/') ? path : `/${path}`)

  if (window.bagswapDesktop?.switchApiFetch) {
    return window.bagswapDesktop.switchApiFetch(relative, init)
  }

  const useProxy =
    import.meta.env.DEV ||
    location.protocol === 'http:' ||
    location.protocol === 'https:'
  const base = useProxy ? '/switch-api' : SWITCH_API_UPSTREAM
  const res = await fetch(`${base}${relative}`, {
    method: init.method ?? 'GET',
    headers: {
      accept: 'application/json',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...init.headers
    },
    body: init.body
  })
  return { ok: res.ok, status: res.status, text: await res.text() }
}

function parseJson<T>(text: string): T {
  return text ? (JSON.parse(text) as T) : ({} as T)
}

export async function fetchLimitOrderConfig(): Promise<LimitOrderConfig> {
  const res = await switchFetch('/limit-orders/config')
  if (!res.ok) throw new Error(`Limit-order config failed (${res.status})`)
  return parseJson<LimitOrderConfig>(res.text)
}

export async function fetchLimitOrderStats(): Promise<{
  active: number
  filled: number
  cancelled: number
  expired: number
  total: number
}> {
  const res = await switchFetch('/limit-orders/stats')
  if (!res.ok) throw new Error(`Limit-order stats failed (${res.status})`)
  return parseJson(res.text)
}

export async function fetchLimitOrders(filters: {
  owner?: string
  maker?: string
  status?: LimitOrderStatus | 'ALL'
  limit?: number
  offset?: number
}): Promise<{ total: number; orders: LimitOrderRecord[] }> {
  const params = new URLSearchParams()
  if (filters.owner) params.set('owner', filters.owner)
  if (filters.maker) params.set('maker', filters.maker)
  if (filters.status && filters.status !== 'ALL') params.set('status', filters.status)
  params.set('limit', String(filters.limit ?? 100))
  params.set('offset', String(filters.offset ?? 0))
  const res = await switchFetch(`/limit-orders?${params.toString()}`)
  if (!res.ok) throw new Error(`Limit-order list failed (${res.status}): ${res.text.slice(0, 180)}`)
  const json = parseJson<{ total?: number; orders?: LimitOrderRecord[] }>(res.text)
  return { total: json.total ?? json.orders?.length ?? 0, orders: json.orders ?? [] }
}

export async function submitLimitOrder(
  body: SignedLimitOrderBody
): Promise<{ success: true; order: LimitOrderRecord } | { error: string }> {
  const payload = JSON.stringify({ ...body, network: SWITCH_API_NETWORK })
  let last = { error: 'Submit failed' }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await switchFetch('/limit-orders', { method: 'POST', body: payload })
    const json = parseJson<{ success?: boolean; order?: LimitOrderRecord; error?: string }>(res.text)
    if (res.ok && json.success && json.order) return { success: true, order: json.order }
    last = { error: json.error || res.text.slice(0, 240) || `HTTP ${res.status}` }
    const retryable = res.status >= 500 || res.status === 429 || res.status === 0
    if (!retryable) return last
    await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)))
  }
  return last
}
