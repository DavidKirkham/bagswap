import { useEffect, useMemo, useState } from 'react'
import { MarketPanel } from '@/components/MarketPanel'
import { SwapCard } from '@/components/SwapCard'
import { defaultPair } from '@/config/tokens'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useSettings } from '@/hooks/useSettings'
import { useSwapTrade } from '@/hooks/useSwapTrade'
import { useTokenList } from '@/hooks/useTokenList'
import { listedToToken } from '@/config/tokens'
import { wrapKind } from '@/lib/swap'

export function SwapPage() {
  const { chainId, network } = useActiveChainId()
  const tokens = useTokenList(chainId)
  const { slippageBips } = useSettings()
  const starter = useMemo(() => defaultPair(network), [network])
  const [input, setInput] = useState(starter.input)
  const [output, setOutput] = useState(starter.output)
  const [typed, setTyped] = useState('1')
  const [field, setField] = useState<'INPUT' | 'OUTPUT'>('INPUT')

  useEffect(() => {
    const next = defaultPair(network)
    setInput(next.input)
    setOutput(next.output)
    setTyped('1')
    setField('INPUT')
  }, [network])

  const inputCurrency = useMemo(() => listedToToken(input), [input])
  const outputCurrency = useMemo(() => listedToToken(output), [output])
  const { trade, loading, error } = useSwapTrade(
    chainId === 369 ? inputCurrency : undefined,
    chainId === 369 ? outputCurrency : undefined,
    chainId === 369 ? typed : undefined,
    field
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
      />
      <MarketPanel
        chainId={chainId}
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
