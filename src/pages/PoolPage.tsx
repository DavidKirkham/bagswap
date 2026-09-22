import { CurrencyAmount, Percent } from '@uniswap/sdk-core'
import { useMemo, useState } from 'react'
import { maxUint256 } from 'viem'
import { useAccount, usePublicClient, useWriteContract } from 'wagmi'
import { SettingsMenu } from '@/components/SettingsMenu'
import { TokenLogo } from '@/components/TokenLogo'
import { TokenModal } from '@/components/TokenModal'
import { ERC20_ABI, ROUTER_ABI } from '@/config/abis'
import { PULSEX_V2 } from '@/config/chain'
import { CURATED_TOKENS, listedToToken, type ListedToken } from '@/config/tokens'
import { useSettings } from '@/hooks/useSettings'
import { useTokenList } from '@/hooks/useTokenList'
import { parseTypedAmount } from '@/lib/format'
import { deadlineTimestamp } from '@/lib/swap'

export function PoolPage() {
  const tokens = useTokenList(369)
  const { address, isConnected } = useAccount()
  const client = usePublicClient()
  const { writeContractAsync, isPending } = useWriteContract()
  const { slippageBips, deadlineMinutes } = useSettings()
  const [tokenA, setTokenA] = useState<ListedToken>(CURATED_TOKENS[0])
  const [tokenB, setTokenB] = useState<ListedToken>(CURATED_TOKENS[2])
  const [amountA, setAmountA] = useState('1')
  const [amountB, setAmountB] = useState('')
  const [picking, setPicking] = useState<'A' | 'B' | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const currencyA = useMemo(() => listedToToken(tokenA), [tokenA])
  const currencyB = useMemo(() => listedToToken(tokenB), [tokenB])

  async function approveIfNeeded(token: ListedToken, amount: bigint) {
    if (!address || !client || token.isNative) return
    const allowance = await client.readContract({
      address: token.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'allowance',
      args: [address, PULSEX_V2.router]
    })
    if (allowance >= amount) return
    await writeContractAsync({
      address: token.address as `0x${string}`,
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [PULSEX_V2.router, maxUint256]
    })
  }

  async function addLiquidity() {
    if (!address) return
    const rawA = parseTypedAmount(amountA, tokenA.decimals)
    const rawB = parseTypedAmount(amountB, tokenB.decimals)
    if (!rawA || !rawB) {
      setStatus('Enter both amounts.')
      return
    }
    const slip = new Percent(slippageBips, 10_000)
    const minA = BigInt(CurrencyAmount.fromRawAmount(currencyA, rawA.toString()).multiply(new Percent(1).subtract(slip)).quotient.toString())
    const minB = BigInt(CurrencyAmount.fromRawAmount(currencyB, rawB.toString()).multiply(new Percent(1).subtract(slip)).quotient.toString())
    const deadline = deadlineTimestamp(deadlineMinutes)

    try {
      setStatus(null)
      if (tokenA.isNative || tokenB.isNative) {
        const token = tokenA.isNative ? tokenB : tokenA
        const tokenAmount = tokenA.isNative ? rawB : rawA
        const ethAmount = tokenA.isNative ? rawA : rawB
        const tokenMin = tokenA.isNative ? minB : minA
        const ethMin = tokenA.isNative ? minA : minB
        await approveIfNeeded(token, tokenAmount)
        await writeContractAsync({
          address: PULSEX_V2.router,
          abi: ROUTER_ABI,
          functionName: 'addLiquidityETH',
          args: [token.address as `0x${string}`, tokenAmount, tokenMin, ethMin, address, deadline],
          value: ethAmount
        })
      } else {
        await approveIfNeeded(tokenA, rawA)
        await approveIfNeeded(tokenB, rawB)
        await writeContractAsync({
          address: PULSEX_V2.router,
          abi: ROUTER_ABI,
          functionName: 'addLiquidity',
          args: [tokenA.address as `0x${string}`, tokenB.address as `0x${string}`, rawA, rawB, minA, minB, address, deadline]
        })
      }
      setStatus('Add-liquidity transaction submitted.')
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Transaction failed')
    }
  }

  return (
    <div className="two-panel">
      <section className="card-kraft swap-card">
        <header>
          <div>
            <h1>Pool</h1>
            <p>PulseX V2 liquidity on PulseChain (369) only. Switch the chain picker to PulseChain to manage LP.</p>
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
        <button type="button" className="swap-go" disabled={!isConnected || isPending} onClick={addLiquidity}>
          {isConnected ? (isPending ? 'Check wallet…' : 'Supply') : 'Connect wallet to supply'}
        </button>
        {status ? <p>{status}</p> : null}
        <TokenModal
          open={picking !== null}
          tokens={tokens}
          selected={picking === 'A' ? tokenA : tokenB}
          chainId={369}
          onClose={() => setPicking(null)}
          onSelect={(token) => (picking === 'A' ? setTokenA(token) : setTokenB(token))}
        />
      </section>
      <aside className="card-dark market">
        <h2>Liquidity</h2>
        <p>
          BagSwap mints PulseX V2 LP tokens via the same router used for swaps. Amounts are sent as desired
          balances; the router refunds unused tokens according to pool reserves.
        </p>
        <p>Slippage { (slippageBips / 100).toFixed(2) }% · deadline {deadlineMinutes} minutes</p>
      </aside>
      <style>{`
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
      `}</style>
    </div>
  )
}
