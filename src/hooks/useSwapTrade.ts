import { Currency, CurrencyAmount, TradeType } from '@uniswap/sdk-core'
import { useEffect, useState } from 'react'
import { usePublicClient } from 'wagmi'
import { parseTypedAmount } from '@/lib/format'
import { bestTradeExactIn, bestTradeExactOut, type BagTrade } from '@/lib/quotes'
import { isWrapPair } from '@/lib/currency'

export type Field = 'INPUT' | 'OUTPUT'

export function useSwapTrade(
  input?: Currency,
  output?: Currency,
  typedValue?: string,
  independentField: Field = 'INPUT',
  chainId = 369
) {
  const client = usePublicClient({ chainId })
  const [trade, setTrade] = useState<BagTrade | undefined>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!client || !input || !output || !typedValue) {
      setTrade(undefined)
      setError(null)
      setLoading(false)
      return
    }
    if (isWrapPair(input, output)) {
      setTrade(undefined)
      setError(null)
      setLoading(false)
      return
    }

    const currency = independentField === 'INPUT' ? input : output
    const raw = parseTypedAmount(typedValue, currency.decimals)
    if (!raw || raw === 0n) {
      setTrade(undefined)
      setError(null)
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)
    const amount = CurrencyAmount.fromRawAmount(currency, raw.toString())
    const job =
      independentField === 'INPUT'
        ? bestTradeExactIn(client, amount, output)
        : bestTradeExactOut(client, input, amount)

    job
      .then((result) => {
        if (cancelled) return
        setTrade(result)
        setError(result ? null : 'No PulseX V2 route found for this pair.')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setTrade(undefined)
        setError(err instanceof Error ? err.message : 'Quote failed')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [client, input, output, typedValue, independentField, chainId])

  return { trade, loading, error, tradeType: independentField === 'INPUT' ? TradeType.EXACT_INPUT : TradeType.EXACT_OUTPUT }
}
