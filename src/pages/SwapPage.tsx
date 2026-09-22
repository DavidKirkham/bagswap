import { useCallback, useEffect, useMemo, useState } from 'react'
import { MarketPanel } from '@/components/MarketPanel'
import { SwapCard } from '@/components/SwapCard'
import { defaultPair } from '@/config/tokens'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useSettings } from '@/hooks/useSettings'
import { useSwapTrade } from '@/hooks/useSwapTrade'
import { useTokenList } from '@/hooks/useTokenList'
import { listedToToken } from '@/config/tokens'
import { wrapKind } from '@/lib/swap'
import type { LiFiQuote } from '@/lib/lifi'

export function SwapPage() {
  const { chainId, network } = useActiveChainId()
  const tokens = useTokenList(chainId)
  const { slippageBips } = useSettings()
  const starter = useMemo(() => defaultPair(network), [network])
  const [input, setInput] = useState(starter.input)
  const [output, setOutput] = useState(starter.output)
  const [typed, setTyped] = useState('1')
  const [field, setField] = useState<'INPUT' | 'OUTPUT'>('INPUT')
  const [agg, setAgg] = useState<{ lifi: LiFiQuote | null; loading: boolean; error: string | null }>({
    lifi: null,
    loading: false,
    error: null
  })
  const onQuote = useCallback(
    (state: { lifi: LiFiQuote | null; loading: boolean; error: string | null }) => setAgg(state),
    []
  )

  useEffect(() => {
    const next = defaultPair(network)
    setInput(next.input)
    setOutput(next.output)
    setTyped('1')
    setField('INPUT')
    setAgg({ lifi: null, loading: false, error: null })
  }, [network])

  const inputCurrency = useMemo(() => listedToToken(input), [input])
  const outputCurrency = useMemo(() => listedToToken(output), [output])
  const wrap = wrapKind(inputCurrency, outputCurrency)
  const { trade, loading, error } = useSwapTrade(
    chainId === 369 ? inputCurrency : undefined,
    chainId === 369 ? outputCurrency : undefined,
    chainId === 369 ? typed : undefined,
    field,
    369
  )

  return (
    <div className="two-panel">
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
      <MarketPanel
        chainId={chainId}
        input={input}
        output={output}
        trade={trade}
        lifi={agg.lifi}
        loading={loading || agg.loading}
        error={error || agg.error}
        slippageBips={slippageBips}
        wrap={network.wrappedNative ? wrap : null}
      />
    </div>
  )
}
