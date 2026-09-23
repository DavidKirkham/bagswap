import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { MarketPanel } from '@/components/MarketPanel'
import { RecentSwaps } from '@/components/RecentSwaps'
import { SwapCard } from '@/components/SwapCard'
import { NETWORK_BY_ID } from '@/config/networks'
import { defaultPair } from '@/config/tokens'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useSettings } from '@/hooks/useSettings'
import { useTokenList } from '@/hooks/useTokenList'
import { listedToToken } from '@/config/tokens'
import { wrapKind } from '@/lib/swap'
import { parseShareAmount, resolveListedToken } from '@/lib/swapLink'
import type { LiFiQuote } from '@/lib/lifi'
import type { PulseQuote } from '@/lib/quotes'

export function SwapPage() {
  const { chainId, network, setChainId } = useActiveChainId()
  const [searchParams] = useSearchParams()
  const tokens = useTokenList(chainId)
  const { slippageBips } = useSettings()
  const starter = useMemo(() => defaultPair(network), [network])
  const [input, setInput] = useState(starter.input)
  const [output, setOutput] = useState(starter.output)
  const [typed, setTyped] = useState('1')
  const [field, setField] = useState<'INPUT' | 'OUTPUT'>('INPUT')
  const [agg, setAgg] = useState<{
    lifi: LiFiQuote | null
    loading: boolean
    error: string | null
    pulse?: PulseQuote
    alternatives?: PulseQuote[]
  }>({
    lifi: null,
    loading: false,
    error: null
  })
  const onQuote = useCallback(
    (state: {
      lifi: LiFiQuote | null
      loading: boolean
      error: string | null
      pulse?: PulseQuote
      alternatives?: PulseQuote[]
    }) => setAgg(state),
    []
  )

  const fromQuery = searchParams.get('from') ?? searchParams.get('input')
  const toQuery = searchParams.get('to') ?? searchParams.get('output')
  const amountQuery = parseShareAmount(
    searchParams.get('amount') ?? searchParams.get('exactAmount') ?? searchParams.get('inputAmount')
  )
  const chainQuery = Number(searchParams.get('chain') || '')
  const queryTargetsThisChain = !Number.isFinite(chainQuery) || chainQuery === chainId
  const hasPairQuery = Boolean(fromQuery || toQuery) && queryTargetsThisChain

  useEffect(() => {
    if (!Number.isFinite(chainQuery) || !NETWORK_BY_ID.has(chainQuery)) return
    setChainId(chainQuery)
  }, [chainQuery, setChainId])

  useEffect(() => {
    if (!hasPairQuery) return
    const nextInput = resolveListedToken(tokens, fromQuery, network)
    const nextOutput = resolveListedToken(tokens, toQuery, network)
    // Ignore invalid params safely — keep current selection when a side fails to resolve.
    if (fromQuery && !nextInput) return
    if (toQuery && !nextOutput) return
    if (nextInput) setInput(nextInput)
    if (nextOutput) setOutput(nextOutput)
    if (amountQuery) {
      setTyped(amountQuery)
      setField('INPUT')
    } else {
      setField('INPUT')
    }
  }, [amountQuery, fromQuery, hasPairQuery, network, toQuery, tokens])

  useEffect(() => {
    if (hasPairQuery) return
    const next = defaultPair(network)
    setInput(next.input)
    setOutput(next.output)
    setTyped('1')
    setField('INPUT')
    setAgg({ lifi: null, loading: false, error: null })
  }, [network, hasPairQuery])

  const inputCurrency = useMemo(() => listedToToken(input), [input])
  const outputCurrency = useMemo(() => listedToToken(output), [output])
  const wrap = wrapKind(inputCurrency, outputCurrency)

  return (
    <div className="two-panel">
      <div className="swap-column">
        <SwapCard
          chainId={chainId}
          tokens={tokens}
          input={input}
          output={output}
          typed={typed}
          field={field}
          onInput={setInput}
          onOutput={setOutput}
          onTyped={setTyped}
          onField={setField}
          onQuote={onQuote}
        />
        <RecentSwaps chainId={chainId} tokens={tokens} />
      </div>
      <MarketPanel
        chainId={chainId}
        input={input}
        output={output}
        trade={agg.pulse?.trade}
        pulseQuote={agg.pulse}
        alternatives={agg.alternatives}
        lifi={agg.lifi}
        loading={agg.loading}
        error={agg.error}
        slippageBips={slippageBips}
        wrap={network.wrappedNative ? wrap : null}
      />
    </div>
  )
}
