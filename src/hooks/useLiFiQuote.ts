import { useEffect, useState } from 'react'
import { fetchLiFiQuote, lifiTokenAddress, type LiFiQuote } from '@/lib/lifi'
import type { ListedToken } from '@/config/tokens'

/** Used only to obtain a display quote when the wallet is not connected. Never sent as the swap `from`. */
export const LIFI_QUOTE_PLACEHOLDER = '0x000000000000000000000000000000000000dEaD'

export function useLiFiQuote(params: {
  enabled: boolean
  chainId: number
  input: ListedToken
  output: ListedToken
  fromAmount: bigint
  fromAddress?: string
  /** When set (fee skimmer path), LI.FI pays out to this wallet while fromAddress is the skimmer. */
  toAddress?: string
  slippageBips: number
}) {
  const [quote, setQuote] = useState<LiFiQuote | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!params.enabled || params.fromAmount === 0n) {
      setQuote(null)
      setError(null)
      setLoading(false)
      return
    }
    let cancelled = false
    const handle = window.setTimeout(() => {
      setLoading(true)
      fetchLiFiQuote({
        chainId: params.chainId,
        fromToken: lifiTokenAddress(params.input),
        toToken: lifiTokenAddress(params.output),
        fromAmount: params.fromAmount.toString(),
        fromAddress: params.fromAddress || LIFI_QUOTE_PLACEHOLDER,
        toAddress: params.toAddress,
        slippageBips: params.slippageBips
      })
        .then((next) => {
          if (cancelled) return
          setQuote(next)
          setError(null)
        })
        .catch((err: unknown) => {
          if (cancelled) return
          setQuote(null)
          setError(err instanceof Error ? err.message : 'Quote failed')
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 280)
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [
    params.enabled,
    params.chainId,
    params.input,
    params.output,
    params.fromAmount,
    params.fromAddress,
    params.toAddress,
    params.slippageBips
  ])

  return { quote, loading, error }
}
