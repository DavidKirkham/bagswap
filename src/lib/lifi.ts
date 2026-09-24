const LIFI_BASE = (import.meta.env.VITE_LIFI_API_URL?.trim() || 'https://li.quest/v1').replace(/\/$/, '')
const ZERO = '0x0000000000000000000000000000000000000000'

export const LIFI_NATIVE = ZERO

export type LiFiQuote = {
  estimate: {
    fromAmount: string
    toAmount: string
    toAmountMin: string
    approvalAddress?: string
    gasCosts?: Array<{ amountUSD?: string }>
  }
  action: {
    fromToken: { address: string; symbol: string; decimals: number; chainId: number }
    toToken: { address: string; symbol: string; decimals: number; chainId: number }
    fromChainId: number
    toChainId: number
    fromAddress?: string
    toAddress?: string
  }
  transactionRequest?: {
    to: `0x${string}`
    data: `0x${string}`
    value: string
    gasLimit?: string
    chainId?: number
  }
  toolDetails?: { name?: string }
  includedSteps?: Array<{ toolDetails?: { name?: string }; tool?: string }>
}

export function lifiTokenAddress(token: { address: string; isNative?: boolean }): string {
  if (token.isNative || token.address === 'PLS' || token.address.toLowerCase() === 'native') return LIFI_NATIVE
  return token.address
}

export async function fetchLiFiQuote(params: {
  chainId: number
  fromToken: string
  toToken: string
  fromAmount: string
  fromAddress: string
  /** Recipient of the swap output. Defaults to fromAddress when omitted. */
  toAddress?: string
  slippageBips: number
}): Promise<LiFiQuote> {
  const query = new URLSearchParams({
    fromChain: String(params.chainId),
    toChain: String(params.chainId),
    fromToken: params.fromToken,
    toToken: params.toToken,
    fromAmount: params.fromAmount,
    fromAddress: params.fromAddress,
    slippage: String(params.slippageBips / 10_000),
    integrator: 'bagswap'
  })
  if (params.toAddress) query.set('toAddress', params.toAddress)
  const key = import.meta.env.VITE_LIFI_API_KEY?.trim()
  const res = await fetch(`${LIFI_BASE}/quote?${query}`, {
    headers: {
      accept: 'application/json',
      ...(key ? { 'x-lifi-api-key': key } : {})
    }
  })
  const json = (await res.json()) as LiFiQuote & { message?: string }
  if (!res.ok) throw new Error(json.message || `LI.FI quote failed (${res.status})`)
  if (!json.estimate?.toAmount) throw new Error(json.message || 'No LI.FI route for this pair')
  return json
}

export async function fetchLiFiTokens(chainId: number): Promise<
  Array<{ address: string; symbol: string; decimals: number; name: string; logoURI?: string; chainId: number }>
> {
  const res = await fetch(`${LIFI_BASE}/tokens?chains=${chainId}`)
  if (!res.ok) return []
  const json = (await res.json()) as {
    tokens?: Record<string, Array<{ address: string; symbol: string; decimals: number; name: string; logoURI?: string; chainId: number }>>
  }
  return json.tokens?.[String(chainId)] ?? []
}

export function lifiRouteLabel(quote: LiFiQuote): string {
  const steps = quote.includedSteps?.map((step) => step.toolDetails?.name || step.tool).filter(Boolean) ?? []
  if (steps.length) return steps.join(' → ')
  return quote.toolDetails?.name || 'LI.FI aggregator'
}
