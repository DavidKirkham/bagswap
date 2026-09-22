import { CurrencyAmount, Percent } from '@uniswap/sdk-core'
import { useState } from 'react'
import { maxUint256 } from 'viem'
import { useAccount, usePublicClient, useWriteContract } from 'wagmi'
import { PositionAmounts, RemoveLiquidityModal } from '@/components/RemoveLiquidityModal'
import { SettingsMenu } from '@/components/SettingsMenu'
import { TokenLogo } from '@/components/TokenLogo'
import { TokenModal } from '@/components/TokenModal'
import { TxStatus } from '@/components/TxStatus'
import { WalletButton } from '@/components/WalletButton'
import { ERC20_ABI, ROUTER_ABI } from '@/config/abis'
import { PULSEX_V2 } from '@/config/chain'
import { explorerAddressUrl } from '@/config/networks'
import { CURATED_TOKENS, listedToToken, type ListedToken } from '@/config/tokens'
import { useEnsureNetwork } from '@/hooks/useEnsureNetwork'
import { useLpPositions } from '@/hooks/useLpPositions'
import { useSettings } from '@/hooks/useSettings'
import { useTokenList } from '@/hooks/useTokenList'
import { formatRawAmount, parseTypedAmount } from '@/lib/format'
import { displaySymbol, LP_SCAN_TOKEN_CAP, poolShareLabel, type LpPosition } from '@/lib/positions'
import { simulateWrite } from '@/lib/simulate'
import { deadlineTimestamp } from '@/lib/swap'
import { recordLocalTx } from '@/lib/txLog'

export function PoolPage() {
  const tokens = useTokenList(369)
  const { address, isConnected } = useAccount()
  const client = usePublicClient({ chainId: 369 })
  const { writeContractAsync, isPending } = useWriteContract()
  const { slippageBips, deadlineMinutes } = useSettings()
  const { walletChainId } = useEnsureNetwork()
  const { positions, loading, error: positionsError, refetch } = useLpPositions(address, tokens)
  const [tokenA, setTokenA] = useState<ListedToken>(CURATED_TOKENS[0])
  const [tokenB, setTokenB] = useState<ListedToken>(CURATED_TOKENS[2])
  const [amountA, setAmountA] = useState('1')
  const [amountB, setAmountB] = useState('')
  const [picking, setPicking] = useState<'A' | 'B' | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null)
  const [removing, setRemoving] = useState<LpPosition | null>(null)

  const currencyA = listedToToken(tokenA)
  const currencyB = listedToToken(tokenB)

  async function approveIfNeeded(token: ListedToken, amount: bigint) {
    if (!address || !client || token.isNative) return
    const allowance = await client.readContract({
      address: token.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'allowance',
      args: [address, PULSEX_V2.router]
    })
    if (allowance >= amount) return
    const sim = await simulateWrite(client, {
      account: address,
      address: token.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [PULSEX_V2.router, maxUint256]
    })
    if (!sim.ok) throw new Error(`Approve would revert: ${sim.reason}`)
    const hash = await writeContractAsync({
      address: token.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [PULSEX_V2.router, maxUint256],
      chainId: 369
    })
    await client.waitForTransactionReceipt({ hash })
    recordLocalTx({ hash, kind: 'approve', summary: `Approve ${token.symbol} for PulseX V2 LP`, at: Date.now() })
  }

  async function addLiquidity() {
    if (!address || !client) return
    if (walletChainId != null && walletChainId !== 369) {
      setError('Switch wallet to PulseChain (369) first.')
      return
    }
    const rawA = parseTypedAmount(amountA, tokenA.decimals)
    const rawB = parseTypedAmount(amountB, tokenB.decimals)
    if (!rawA || !rawB) {
      setError('Enter both amounts.')
      return
    }
    const slip = new Percent(slippageBips, 10_000)
    const minA = BigInt(
      CurrencyAmount.fromRawAmount(currencyA, rawA.toString())
        .multiply(new Percent(1).subtract(slip))
        .quotient.toString()
    )
    const minB = BigInt(
      CurrencyAmount.fromRawAmount(currencyB, rawB.toString())
        .multiply(new Percent(1).subtract(slip))
        .quotient.toString()
    )
    const deadline = deadlineTimestamp(deadlineMinutes)

    try {
      setError(null)
      setStatus(null)
      setTxHash(null)
      if (tokenA.isNative || tokenB.isNative) {
        const token = tokenA.isNative ? tokenB : tokenA
        const tokenAmount = tokenA.isNative ? rawB : rawA
        const ethAmount = tokenA.isNative ? rawA : rawB
        const tokenMin = tokenA.isNative ? minB : minA
        const ethMin = tokenA.isNative ? minA : minB
        await approveIfNeeded(token, tokenAmount)
        const sim = await simulateWrite(client, {
          account: address,
          address: PULSEX_V2.router,
          abi: ROUTER_ABI,
          functionName: 'addLiquidityETH',
          args: [token.address as `0x${string}`, tokenAmount, tokenMin, ethMin, address, deadline],
          value: ethAmount
        })
        if (!sim.ok) throw new Error(`Add liquidity would revert: ${sim.reason}`)
        const hash = await writeContractAsync({
          address: PULSEX_V2.router,
          abi: ROUTER_ABI,
          functionName: 'addLiquidityETH',
          args: [token.address as `0x${string}`, tokenAmount, tokenMin, ethMin, address, deadline],
          value: ethAmount,
          chainId: 369
        })
        setTxHash(hash)
        await client.waitForTransactionReceipt({ hash })
        recordLocalTx({
          hash,
          kind: 'add-liquidity',
          summary: `Add ${tokenA.symbol}/${tokenB.symbol} on PulseX V2`,
          at: Date.now()
        })
      } else {
        await approveIfNeeded(tokenA, rawA)
        await approveIfNeeded(tokenB, rawB)
        const sim = await simulateWrite(client, {
          account: address,
          address: PULSEX_V2.router,
          abi: ROUTER_ABI,
          functionName: 'addLiquidity',
          args: [
            tokenA.address as `0x${string}`,
            tokenB.address as `0x${string}`,
            rawA,
            rawB,
            minA,
            minB,
            address,
            deadline
          ]
        })
        if (!sim.ok) throw new Error(`Add liquidity would revert: ${sim.reason}`)
        const hash = await writeContractAsync({
          address: PULSEX_V2.router,
          abi: ROUTER_ABI,
          functionName: 'addLiquidity',
          args: [
            tokenA.address as `0x${string}`,
            tokenB.address as `0x${string}`,
            rawA,
            rawB,
            minA,
            minB,
            address,
            deadline
          ],
          chainId: 369
        })
        setTxHash(hash)
        await client.waitForTransactionReceipt({ hash })
        recordLocalTx({
          hash,
          kind: 'add-liquidity',
          summary: `Add ${tokenA.symbol}/${tokenB.symbol} on PulseX V2`,
          at: Date.now()
        })
      }
      setStatus('Liquidity added.')
      refetch()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transaction failed')
      setStatus(null)
    }
  }

  return (
    <div className="two-panel pool-page">
      <section className="card-kraft swap-card">
        <header>
          <div>
            <h1>Add liquidity</h1>
            <p>PulseX V2 on PulseChain (369). Router refunds unused amounts against pool reserves.</p>
          </div>
          <SettingsMenu />
        </header>
        <label className="pool-field">
          Token A
          <div>
            <button type="button" onClick={() => setPicking('A')}>
              <TokenLogo token={tokenA} /> {tokenA.symbol}
            </button>
            <input value={amountA} onChange={(event) => setAmountA(event.target.value.replace(/[^0-9.]/g, ''))} />
          </div>
        </label>
        <label className="pool-field">
          Token B
          <div>
            <button type="button" onClick={() => setPicking('B')}>
              <TokenLogo token={tokenB} /> {tokenB.symbol}
            </button>
            <input value={amountB} onChange={(event) => setAmountB(event.target.value.replace(/[^0-9.]/g, ''))} />
          </div>
        </label>
        <button type="button" className="swap-go" disabled={!isConnected || isPending} onClick={() => void addLiquidity()}>
          {isConnected ? (isPending ? 'Check wallet…' : 'Supply') : 'Connect wallet to supply'}
        </button>
        <TxStatus hash={txHash} chainId={369} message={status} error={error} />
        <p className="fine">
          Slippage {(slippageBips / 100).toFixed(2)}% · deadline {deadlineMinutes} minutes · PulseX V2 router
        </p>
        <TokenModal
          open={picking !== null}
          tokens={tokens}
          selected={picking === 'A' ? tokenA : tokenB}
          chainId={369}
          onClose={() => setPicking(null)}
          onSelect={(token) => (picking === 'A' ? setTokenA(token) : setTokenB(token))}
        />
      </section>

      <aside className="card-dark positions">
        <header>
          <h2>Your liquidity</h2>
          <p>LP balances on PulseX V1/V2, 9inch V2, and SparkSwap V2 among listed tokens.</p>
        </header>
        {!isConnected ? (
          <div className="empty">
            <p>Connect a wallet to load your PulseChain LP positions.</p>
            <WalletButton />
          </div>
        ) : loading ? (
          <p className="muted">Scanning factories for LP tokens…</p>
        ) : positionsError ? (
          <p className="err">{positionsError}</p>
        ) : positions.length === 0 ? (
          <p className="muted">
            No LP tokens found for this address in scanned pairs (up to {LP_SCAN_TOKEN_CAP} listed tokens × four
            factories). Exotic pools outside the curated/list set are not enumerated — PulseX V2 has too many pairs for
            a full <code>allPairs</code> walk in the browser.
          </p>
        ) : (
          <ul>
            {positions.map((position) => (
              <li key={position.id}>
                <div className="pair-head">
                  <TokenLogo token={position.token0} />
                  <TokenLogo token={position.token1} />
                  <div>
                    <strong>
                      {displaySymbol(position.token0)} / {displaySymbol(position.token1)}
                    </strong>
                    <em>
                      {position.venue.name} · {poolShareLabel(position.lpBalance, position.totalSupply)} of pool
                    </em>
                  </div>
                </div>
                <p className="amounts">
                  <PositionAmounts position={position} />
                </p>
                <p className="lp">
                  LP {formatRawAmount(position.lpBalance, 18, 6)}{' '}
                  <a href={explorerAddressUrl(369, position.pair)} target="_blank" rel="noopener noreferrer">
                    pair
                  </a>
                </p>
                <button type="button" className="remove" onClick={() => setRemoving(position)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      {removing ? (
        <RemoveLiquidityModal
          position={removing}
          onClose={() => setRemoving(null)}
          onDone={() => refetch()}
        />
      ) : null}

      <style>{`
        .pool-page h1, .positions h2 { font-family: var(--font-display); margin: 0; }
        .pool-page header, .positions header { margin-bottom: 16px; }
        .pool-page header p, .positions header p { margin: 6px 0 0; color: var(--text-muted); font-size: 13px; }
        .pool-field { display: grid; gap: 8px; margin-bottom: 14px; color: var(--text-muted); }
        .pool-field div { display: flex; gap: 10px; align-items: center; background: var(--surface-2); border: 1px solid var(--line); border-radius: 16px; padding: 10px; }
        .pool-field button {
          display: flex; gap: 8px; align-items: center; border: 0; border-radius: 999px;
          background: var(--surface-3); color: var(--text); padding: 8px 12px;
        }
        .pool-field input { flex: 1; border: 0; background: transparent; font-size: 22px; min-width: 0; color: var(--text); }
        .swap-go {
          width: 100%; border: 0; border-radius: 16px; padding: 16px;
          background: var(--accent); color: var(--on-accent); font-size: 18px; font-weight: 700;
        }
        .swap-go:disabled { opacity: 0.55; cursor: not-allowed; }
        .fine { color: var(--text-dim); font-size: 12px; margin: 12px 0 0; }
        .positions { padding: 22px; }
        .positions .empty {
          display: grid; gap: 14px; justify-items: start;
          background: var(--surface-2); border: 1px solid var(--line);
          border-radius: var(--radius-lg); padding: 16px;
        }
        .positions .muted, .positions .empty p { color: var(--text-muted); margin: 0; font-size: 14px; line-height: 1.45; }
        .positions .err { color: var(--danger); }
        .positions ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 12px; }
        .positions li {
          background: var(--surface-2); border: 1px solid var(--line);
          border-radius: var(--radius-lg); padding: 14px; display: grid; gap: 8px;
        }
        .pair-head { display: flex; gap: 8px; align-items: center; }
        .pair-head .token-logo:nth-child(2) { margin-left: -10px; box-shadow: 0 0 0 2px var(--surface-2); }
        .pair-head div { display: grid; min-width: 0; }
        .pair-head em { font-style: normal; font-size: 12px; color: var(--text-muted); }
        .amounts, .lp { margin: 0; font-size: 13px; color: var(--text); font-variant-numeric: tabular-nums; }
        .lp { color: var(--text-muted); }
        .remove {
          justify-self: start; border: 1px solid var(--line); border-radius: 999px;
          background: var(--accent-soft); color: var(--accent); padding: 8px 14px; font-weight: 650;
        }
      `}</style>
    </div>
  )
}
