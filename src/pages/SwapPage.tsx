import { useMemo, useState } from 'react'
import { MarketPanel } from '@/components/MarketPanel'
import { SwapCard } from '@/components/SwapCard'
import { CURATED_TOKENS, listedToToken } from '@/config/tokens'
import { useSettings } from '@/hooks/useSettings'
import { useSwapTrade } from '@/hooks/useSwapTrade'
import { useTokenList } from '@/hooks/useTokenList'
import { wrapKind } from '@/lib/swap'

export function SwapPage() {
  const tokens = useTokenList()
  const { slippageBips } = useSettings()
  const [input, setInput] = useState(CURATED_TOKENS[0])
  const [output, setOutput] = useState(CURATED_TOKENS[2])
  const [typed, setTyped] = useState('1')
  const [field, setField] = useState<'INPUT' | 'OUTPUT'>('INPUT')
  const inputCurrency = useMemo(() => listedToToken(input), [input])
  const outputCurrency = useMemo(() => listedToToken(output), [output])
  const { trade, loading, error } = useSwapTrade(inputCurrency, outputCurrency, typed, field)

  return (
    <div className="two-panel">
      <SwapCard
        tokens={tokens}
        input={input}
        output={output}
        typed={typed}
        field={field}
        trade={trade}
        loading={loading}
        error={error}
        onInput={setInput}
        onOutput={setOutput}
        onTyped={setTyped}
        onField={setField}
      />
      <MarketPanel
        input={input}
        output={output}
        trade={trade}
        loading={loading}
        error={error}
        slippageBips={slippageBips}
        wrap={wrapKind(inputCurrency, outputCurrency)}
      />
    </div>
  )
}
