import { useMemo, useState } from 'react'
import { maxUint256 } from 'viem'
import { useAccount, usePublicClient, useWriteContract } from 'wagmi'
import { TokenLogo } from '@/components/TokenLogo'
import { TxStatus } from '@/components/TxStatus'
import { PAIR_ABI, ROUTER_ABI } from '@/config/abis'
import { WPLS_ADDRESS } from '@/config/chain'
import { useSettings } from '@/hooks/useSettings'
import { formatRawAmount } from '@/lib/format'
import { recordLocalTx } from '@/lib/txLog'
import {
  displaySymbol,
  isWplsAddress,
  type LpPosition,
  pooledAmount,
  withdrawPreview
} from '@/lib/positions'
import { simulateWrite } from '@/lib/simulate'
import { deadlineTimestamp } from '@/lib/swap'

const PRESETS = [25, 50, 75, 100] as const

export function RemoveLiquidityModal({
  position,
  onClose,
  onDone
}: {
  position: LpPosition
  onClose: () => void
  onDone: () => void
}) {
  const { address } = useAccount()
  const client = usePublicClient({ chainId: 369 })
  const { writeContractAsync, isPending } = useWriteContract()
  const { slippageBips, deadlineMinutes, unlimitedApproval } = useSettings()
  const [percent, setPercent] = useState(100)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [hash, setHash] = useState<`0x${string}` | null>(null)
  const [done, setDone] = useState(false)

  const liquidity = useMemo(() => (position.lpBalance * BigInt(percent)) / 100n, [percent, position.lpBalance])
  const preview = useMemo(() => withdrawPreview(position, liquidity), [liquidity, position])
  const slipBps = BigInt(Math.max(0, Math.min(10_000, slippageBips)))
  const min0 = (preview.amount0 * (10_000n - slipBps)) / 10_000n
  const min1 = (preview.amount1 * (10_000n - slipBps)) / 10_000n
  const unwrapWpls = isWplsAddress(position.token0.address) || isWplsAddress(position.token1.address)
  const token0Label = displaySymbol(position.token0)
  const token1Label = displaySymbol(position.token1)

  async function ensureLpAllowance() {
    if (!address || !client) return
    const allowance = await client.readContract({
      address: position.pair,
      abi: PAIR_ABI,
      functionName: 'allowance',
      args: [address, position.venue.router]
    })
    if (allowance >= liquidity) return
    setStatus(`Approve ${token0Label}/${token1Label} LP…`)
    const amount = unlimitedApproval ? maxUint256 : liquidity
    const sim = await simulateWrite(client, {
      account: address,
      address: position.pair,
      abi: PAIR_ABI,
      functionName: 'approve',
      args: [position.venue.router, amount]
    })
    if (!sim.ok) throw new Error(`Approve would revert: ${sim.reason}`)
    const approveHash = await writeContractAsync({
      address: position.pair,
      abi: PAIR_ABI,
      functionName: 'approve',
      args: [position.venue.router, amount],
      chainId: 369
    })
    await client.waitForTransactionReceipt({ hash: approveHash })
    recordLocalTx({
      hash: approveHash,
      kind: 'approve',
      summary: `Approve ${token0Label}/${token1Label} LP on ${position.venue.name}`,
      at: Date.now()
    })
  }

  async function onRemove() {
    if (!address || !client) return
    if (liquidity === 0n) {
      setError('Choose an amount greater than zero.')
      return
    }
    setError(null)
    setHash(null)
    try {
      await ensureLpAllowance()
      const deadline = deadlineTimestamp(deadlineMinutes)
      if (unwrapWpls) {
        const wplsIs0 = position.token0.address.toLowerCase() === WPLS_ADDRESS.toLowerCase()
        const token = wplsIs0 ? position.token1 : position.token0
        const tokenMin = wplsIs0 ? min1 : min0
        const ethMin = wplsIs0 ? min0 : min1
        setStatus('Confirm remove in wallet…')
        const sim = await simulateWrite(client, {
          account: address,
          address: position.venue.router,
          abi: ROUTER_ABI,
          functionName: 'removeLiquidityETH',
          args: [token.address as `0x${string}`, liquidity, tokenMin, ethMin, address, deadline]
        })
        if (!sim.ok) throw new Error(`Remove would revert: ${sim.reason}`)
        const tx = await writeContractAsync({
          address: position.venue.router,
          abi: ROUTER_ABI,
          functionName: 'removeLiquidityETH',
          args: [token.address as `0x${string}`, liquidity, tokenMin, ethMin, address, deadline],
          chainId: 369
        })
        setHash(tx)
        await client.waitForTransactionReceipt({ hash: tx })
        recordLocalTx({
          hash: tx,
          kind: 'remove-liquidity',
          summary: `Remove ${percent}% ${token0Label}/${token1Label} on ${position.venue.name}`,
          at: Date.now()
        })
      } else {
        setStatus('Confirm remove in wallet…')
        const sim = await simulateWrite(client, {
          account: address,
          address: position.venue.router,
          abi: ROUTER_ABI,
          functionName: 'removeLiquidity',
          args: [
            position.token0.address as `0x${string}`,
            position.token1.address as `0x${string}`,
            liquidity,
            min0,
            min1,
            address,
            deadline
          ]
        })
        if (!sim.ok) throw new Error(`Remove would revert: ${sim.reason}`)
        const tx = await writeContractAsync({
          address: position.venue.router,
          abi: ROUTER_ABI,
          functionName: 'removeLiquidity',
          args: [
            position.token0.address as `0x${string}`,
            position.token1.address as `0x${string}`,
            liquidity,
            min0,
            min1,
            address,
            deadline
          ],
          chainId: 369
        })
        setHash(tx)
        await client.waitForTransactionReceipt({ hash: tx })
        recordLocalTx({
          hash: tx,
          kind: 'remove-liquidity',
          summary: `Remove ${percent}% ${token0Label}/${token1Label} on ${position.venue.name}`,
          at: Date.now()
        })
      }
      setStatus('Liquidity removed.')
      setDone(true)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Remove failed')
      setStatus(null)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal card-kraft" onClick={(event) => event.stopPropagation()}>
        <h2>Remove liquidity</h2>
        <p className="chain">
          {token0Label} / {token1Label} · {position.venue.name}
        </p>
        <div className="presets" role="group" aria-label="Percent of position">
          {PRESETS.map((value) => (
            <button key={value} type="button" className={percent === value ? 'on' : ''} onClick={() => setPercent(value)}>
              {value === 100 ? 'Max' : `${value}%`}
            </button>
          ))}
        </div>
        <label className="pct">
          {percent}%
          <input
            type="range"
            min={1}
            max={100}
            value={percent}
            onChange={(event) => setPercent(Number(event.target.value))}
          />
        </label>
        <ul>
          <li>
            <span>LP tokens</span>
            <b>
              {formatRawAmount(liquidity, 18, 6)} / {formatRawAmount(position.lpBalance, 18, 6)}
            </b>
          </li>
          <li>
            <span className="recv">
              <TokenLogo token={position.token0} size={22} /> {token0Label}
            </span>
            <b>{formatRawAmount(preview.amount0, position.token0.decimals, 6)}</b>
          </li>
          <li>
            <span className="recv">
              <TokenLogo token={position.token1} size={22} /> {token1Label}
            </span>
            <b>{formatRawAmount(preview.amount1, position.token1.decimals, 6)}</b>
          </li>
          <li>
            <span>Min received</span>
            <b>
              {formatRawAmount(min0, position.token0.decimals, 6)} {token0Label} ·{' '}
              {formatRawAmount(min1, position.token1.decimals, 6)} {token1Label}
            </b>
          </li>
          <li>
            <span>Slippage</span>
            <b>{(slippageBips / 100).toFixed(2)}%</b>
          </li>
        </ul>
        {unwrapWpls ? (
          <p className="hint">WPLS side is withdrawn as native PLS via removeLiquidityETH.</p>
        ) : null}
        <button type="button" className="go" disabled={isPending || liquidity === 0n || done} onClick={() => void onRemove()}>
          {done ? 'Removed' : isPending ? 'Check wallet…' : `Remove ${percent}%`}
        </button>
        <button type="button" className="close" onClick={onClose}>
          Cancel
        </button>
        <TxStatus hash={hash} chainId={369} message={status} error={error} />
      </div>
      <style>{`
        .modal-backdrop {
          position: fixed; inset: 0; background: rgba(8, 14, 24, 0.78);
          display: grid; place-items: center; z-index: 50;
        }
        .modal { width: min(440px, calc(100% - 32px)); padding: 22px; }
        .modal h2 { margin: 0 0 8px; font-family: var(--font-display); }
        .chain { margin: 0 0 14px; color: var(--text-muted); font-size: 13px; }
        .presets { display: flex; gap: 8px; margin-bottom: 12px; }
        .presets button {
          flex: 1; border: 1px solid var(--line); border-radius: 999px;
          background: var(--surface-2); color: var(--text); padding: 8px;
        }
        .presets button.on { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
        .pct { display: grid; gap: 6px; color: var(--text-muted); font-size: 13px; margin-bottom: 12px; }
        .pct input { width: 100%; accent-color: var(--accent); }
        ul { list-style: none; padding: 0; margin: 0 0 12px; display: grid; gap: 8px; }
        li { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; align-items: center; }
        .recv { display: inline-flex; align-items: center; gap: 8px; color: var(--text-muted); }
        .hint { margin: 0 0 10px; color: var(--text-dim); font-size: 12px; }
        .go, .close { width: 100%; border: 0; border-radius: 14px; padding: 12px; margin-top: 8px; }
        .go { background: var(--accent); color: var(--on-accent); font-weight: 700; }
        .go:disabled { opacity: 0.55; cursor: not-allowed; }
        .close { background: transparent; color: var(--text-muted); }
      `}</style>
    </div>
  )
}

export function PositionAmounts({ position }: { position: LpPosition }) {
  const amount0 = pooledAmount(position.lpBalance, position.reserve0, position.totalSupply)
  const amount1 = pooledAmount(position.lpBalance, position.reserve1, position.totalSupply)
  return (
    <>
      {formatRawAmount(amount0, position.token0.decimals, 6)} {displaySymbol(position.token0)} ·{' '}
      {formatRawAmount(amount1, position.token1.decimals, 6)} {displaySymbol(position.token1)}
    </>
  )
}
