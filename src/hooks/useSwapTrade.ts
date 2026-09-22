import { Currency, CurrencyAmount, TradeType } from '@uniswap/sdk-core'
import { useEffect, useState } from 'react'
import { usePublicClient } from 'wagmi'
import { parseTypedAmount } from '@/lib/format'
import { quotePulseVenues, type BagTrade, type PulseQuote } from '@/lib/quotes'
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
  const [quote, setQuote] = useState<PulseQuote | undefined>()
  const [alternatives, setAlternatives] = useState<PulseQuote[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!client || !input || !output || !typedValue) {
      setTrade(undefined)
      setQuote(undefined)
      setAlternatives([])
      setError(null)
      setLoading(false)
      return
    }
    if (isWrapPair(input, output)) {
      setTrade(undefined)
      setQuote(undefined)
      setAlternatives([])
      setError(null)
      setLoading(false)
      return
    }

    const currency = independentField === 'INPUT' ? input : output
    const raw = parseTypedAmount(typedValue, currency.decimals)
    if (!raw || raw === 0n) {
      setTrade(undefined)
      setQuote(undefined)
      setAlternatives([])
      setError(null)
      return
    }

    let cancelled = false
    setLoading(true)
    setError(null)
    const amount = CurrencyAmount.fromRawAmount(currency, raw.toString())
    const exactIn = independentField === 'INPUT'
    const job = quotePulseVenues(client, amount, exactIn ? output : input, exactIn)

    job
      .then((result) => {
        if (cancelled) return
        setQuote(result.best)
        setTrade(result.best?.trade)
        setAlternatives(result.alternatives)
        setError(result.best ? null : 'No route on PulseX, 9inch, or SparkSwap for this pair.')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setTrade(undefined)
        setQuote(undefined)
        setAlternatives([])
        setError(err instanceof Error ? err.message : 'Quote failed')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [client, input, output, typedValue, independentField, chainId])

  return {
    trade,
    quote,
    alternatives,
    loading,
    error,
    tradeType: independentField === 'INPUT' ? TradeType.EXACT_INPUT : TradeType.EXACT_OUTPUT
  }
}
