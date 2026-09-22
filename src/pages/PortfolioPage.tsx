import { useAccount } from 'wagmi'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useTokenList } from '@/hooks/useTokenList'
import { listedToToken, type ListedToken } from '@/config/tokens'
import { useCurrencyBalance } from '@/hooks/useTokenBalance'
import { TokenLogo } from '@/components/TokenLogo'
import { listLocalTx, subscribeTxLog } from '@/lib/txLog'
import { explorerTxUrl } from '@/config/networks'
import { useSyncExternalStore } from 'react'

function BalRow({ token, chainId }: { token: ListedToken; chainId: number }) {
  const currency = listedToToken(token)
  const bal = useCurrencyBalance(currency, chainId)
  if (bal.value === 0n) return null
  return (
    <li>
      <TokenLogo token={token} />
      <strong>{token.symbol}</strong>
      <span>{bal.formatted}</span>
    </li>
  )
}

export function PortfolioPage() {
  const { address, isConnected } = useAccount()
  const { chainId, network } = useActiveChainId()
  const tokens = useTokenList(chainId).slice(0, 30)
  const txs = useSyncExternalStore(subscribeTxLog, listLocalTx, listLocalTx)

  return (
    <section className="card-kraft portfolio">
      <h1>Portfolio</h1>
      <p>
        {isConnected ? address : 'Connect a wallet'} · {network.name}
      </p>
      <h2>Balances</h2>
      <ul className="bals">
        {tokens.map((token) => (
          <BalRow key={`${token.chainId}-${token.address}`} token={token} chainId={chainId} />
        ))}
      </ul>
      <h2>Activity</h2>
      <ul>
        {txs.map((tx) => (
          <li key={tx.hash}>
            <span>{tx.kind}</span> {tx.summary}{' '}
            <a href={explorerTxUrl(chainId, tx.hash)} target="_blank" rel="noopener noreferrer">
              {tx.hash.slice(0, 10)}…
            </a>
          </li>
        ))}
      </ul>
      {txs.length === 0 ? <p>No local activity yet. Swaps and limit orders you send from this browser appear here.</p> : null}
      <style>{`
        .portfolio { padding: 28px; }
        h1, h2 { font-family: var(--font-display); }
        .bals li { display: flex; gap: 10px; align-items: center; padding: 8px 0; }
        a { color: var(--amber-pressed); }
      `}</style>
    </section>
  )
}
