import { useMemo } from 'react'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useTokenList } from '@/hooks/useTokenList'
import { SWAP_BACKEND_COUNTS } from '@/config/networks'
import { TokenLogo } from '@/components/TokenLogo'

export function ExplorePage() {
  const { chainId, network } = useActiveChainId()
  const tokens = useTokenList(chainId)
  const shown = useMemo(() => tokens.slice(0, 80), [tokens])

  return (
    <section className="card-kraft explore">
      <h1>Explore</h1>
      <p>
        Token lists on {network.name} ({network.id}). {SWAP_BACKEND_COUNTS.total} networks in the registry ·{' '}
        {SWAP_BACKEND_COUNTS.lifi + SWAP_BACKEND_COUNTS.pulsex} with swap backends.
      </p>
      <ul>
        {shown.map((token) => (
          <li key={`${token.chainId}-${token.address}`}>
            <TokenLogo token={token} />
            <div>
              <strong>{token.symbol}</strong>
              <span>
                {token.name} · {token.source ?? 'list'}
                {token.isNative ? '' : ` · ${token.address.slice(0, 8)}…`}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <style>{`
        .explore { padding: 28px; }
        .explore h1 { font-family: var(--font-display); margin: 0 0 8px; }
        ul { list-style: none; padding: 0; display: grid; gap: 8px; }
        li { display: flex; gap: 12px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--line-kraft); }
        li span { display: block; font-size: 12px; color: var(--kraft-ink); }
      `}</style>
    </section>
  )
}
