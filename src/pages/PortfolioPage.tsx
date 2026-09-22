import { useMemo, useState, useSyncExternalStore } from 'react'
import { isAddress } from 'viem'
import { useAccount, useBalance, useReadContract } from 'wagmi'
import { ERC20_ABI } from '@/config/abis'
import { explorerTxUrl } from '@/config/networks'
import { type ListedToken } from '@/config/tokens'
import { TokenLogo } from '@/components/TokenLogo'
import { WalletButton } from '@/components/WalletButton'
import { useActiveChainId } from '@/hooks/useActiveChain'
import { useTokenList } from '@/hooks/useTokenList'
import { listLocalTx, subscribeTxLog } from '@/lib/txLog'
import { shortenAddress } from '@/lib/currency'

const ZERO = '0x0000000000000000000000000000000000000000'
const HIDE_SMALL_KEY = 'bagswap.hideSmallBalances'

function isNativeToken(token: ListedToken): boolean {
  if (token.isNative) return true
  const address = token.address.toLowerCase()
  return (
    address === 'native' ||
    address === 'pls' ||
    address === ZERO ||
    address === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
  )
}

function dustFloor(decimals: number): bigint {
  const exp = Math.max(0, Math.min(255, decimals) - 4)
  return 10n ** BigInt(exp)
}

function formatUnitsLoose(value: bigint, decimals: number): string {
  const safe = Number.isFinite(decimals) ? Math.max(0, Math.min(255, Math.floor(decimals))) : 18
  const base = 10n ** BigInt(safe)
  const whole = value / base
  const frac = (value % base).toString().padStart(safe, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : whole.toString()
}

function BalRow({ token, chainId, hideSmall }: { token: ListedToken; chainId: number; hideSmall: boolean }) {
  const { address } = useAccount()
  const native = isNativeToken(token)
  const tokenAddress = !native && isAddress(token.address) ? (token.address as `0x${string}`) : undefined

  const nativeBal = useBalance({
    address,
    chainId,
    query: { enabled: Boolean(address && native && chainId) }
  })
  const erc20Bal = useReadContract({
    address: tokenAddress,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId,
    query: { enabled: Boolean(address && tokenAddress && chainId) }
  })

  const value = native ? (nativeBal.data?.value ?? 0n) : (erc20Bal.data ?? 0n)
  const formatted = native
    ? (nativeBal.data?.formatted ?? '0')
    : erc20Bal.data != null
      ? formatUnitsLoose(erc20Bal.data, token.decimals)
      : '0'
  const loading = native ? nativeBal.isLoading : erc20Bal.isLoading
  const hidden = value === 0n || (hideSmall && value < dustFloor(token.decimals))

  if (loading) {
    return (
      <li className="loading">
        <TokenLogo token={token} />
        <strong>{token.symbol}</strong>
        <span>…</span>
      </li>
    )
  }
  if (hidden) return null

  return (
    <li>
      <TokenLogo token={token} />
      <div>
        <strong>{token.symbol}</strong>
        <em>{token.name}</em>
      </div>
      <span>{formatted}</span>
    </li>
  )
}

export function PortfolioPage() {
  const { address, isConnected } = useAccount()
  const { chainId, network } = useActiveChainId()
  const listed = useTokenList(chainId)
  const tokens = useMemo(() => listed.slice(0, 40), [listed])
  const txs = useSyncExternalStore(subscribeTxLog, listLocalTx, listLocalTx)
  const [hideSmall, setHideSmall] = useState(() => {
    try {
      return localStorage.getItem(HIDE_SMALL_KEY) !== '0'
    } catch {
      return true
    }
  })

  return (
    <section className="card-kraft portfolio">
      <header>
        <div>
          <h1>Portfolio</h1>
          <p>
            {isConnected && address ? shortenAddress(address) : 'Wallet disconnected'} · {network.name} ({network.id})
          </p>
        </div>
        {isConnected ? (
          <label className="hide-small">
            <input
              type="checkbox"
              checked={hideSmall}
              onChange={(event) => {
                const next = event.target.checked
                setHideSmall(next)
                try {
                  localStorage.setItem(HIDE_SMALL_KEY, next ? '1' : '0')
                } catch {
                  /* ignore */
                }
              }}
            />
            Hide small balances
          </label>
        ) : null}
      </header>

      <h2>Balances</h2>
      {!isConnected ? (
        <div className="empty">
          <p>Connect a wallet to load listed-token balances on {network.name}.</p>
          <WalletButton />
        </div>
      ) : (
        <>
          <ul className="bals">
            {tokens.map((token) => (
              <BalRow key={`${token.chainId}-${token.address}`} token={token} chainId={chainId} hideSmall={hideSmall} />
            ))}
          </ul>
          <p className="empty-note bals-empty">
            No listed-token balances on {network.name} yet
            {hideSmall ? ' (small balances hidden).' : '.'} Native and curated tokens are checked first.
          </p>
        </>
      )}

      <h2>Activity</h2>
      <ul className="activity">
        {txs.map((tx) => (
          <li key={tx.hash}>
            <span>{tx.kind}</span> {tx.summary}{' '}
            <a href={explorerTxUrl(chainId, tx.hash)} target="_blank" rel="noopener noreferrer">
              {tx.hash.slice(0, 10)}…
            </a>
          </li>
        ))}
      </ul>
      {txs.length === 0 ? (
        <p className="empty-note">No local activity yet. Swaps and limit orders you send from this browser appear here.</p>
      ) : null}

      <style>{`
        .portfolio { padding: 28px; }
        .portfolio header { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
        .portfolio h1, .portfolio h2 { font-family: var(--font-display); margin: 0; }
        .portfolio header p { margin: 6px 0 0; color: var(--text-muted); }
        .portfolio h2 { margin: 22px 0 12px; font-size: 20px; }
        .hide-small { display: flex; align-items: center; gap: 8px; color: var(--text-muted); font-size: 13px; }
        .bals, .activity { list-style: none; padding: 0; margin: 0; }
        .bals li, .activity li {
          display: flex; gap: 10px; align-items: center; padding: 10px 0;
          border-bottom: 1px solid var(--line); color: var(--text);
        }
        .bals li div { flex: 1; min-width: 0; display: grid; }
        .bals li em { font-style: normal; font-size: 12px; color: var(--text-muted); }
        .bals li > span { margin-left: auto; font-variant-numeric: tabular-nums; }
        .bals li.loading { color: var(--text-dim); }
        .empty {
          display: grid; gap: 14px; justify-items: start;
          background: var(--surface-2); border: 1px solid var(--line);
          border-radius: var(--radius-lg); padding: 18px;
        }
        .empty p, .empty-note { margin: 0; color: var(--text-muted); }
        .bals:not(:empty) + .bals-empty { display: none; }
        .activity a { color: var(--accent); }
      `}</style>
    </section>
  )
}
