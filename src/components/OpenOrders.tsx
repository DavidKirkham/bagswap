import { useState } from 'react'
import { useAccount, usePublicClient, useWriteContract } from 'wagmi'
import { EXPLORER_URL } from '@/config/chain'
import { LIMIT_ORDER_ABI, PLS_FLOW_ABI } from '@/config/switch'
import { useWalletLimitOrders, useSwitchLimitConfig } from '@/hooks/useSwitchLimit'
import { formatRawAmount } from '@/lib/format'
import { recordLocalTx } from '@/lib/txLog'
import type { LimitOrderStatus, LimitOrderRecord } from '@/lib/switchApi'
import { shortenAddress } from '@/lib/currency'
import type { ListedToken } from '@/config/tokens'

function tokenLabel(address: string, tokens: ListedToken[]): string {
  const hit = tokens.find((token) => !token.isNative && token.address.toLowerCase() === address.toLowerCase())
  return hit?.symbol ?? shortenAddress(address)
}

export function OpenOrders({ tokens }: { tokens: ListedToken[] }) {
  const { address, isConnected } = useAccount()
  const client = usePublicClient()
  const { writeContractAsync, isPending } = useWriteContract()
  const live = useSwitchLimitConfig().data
  const [filter, setFilter] = useState<LimitOrderStatus | 'ALL'>('ACTIVE')
  const { data, refetch, isFetching, error } = useWalletLimitOrders(address, filter)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const plsFlow = live?.plsFlowContract.toLowerCase()

  async function cancel(order: LimitOrderRecord) {
    if (!address) return
    setMsg(null)
    setBusy(order.id)
    try {
      const nonce = BigInt(order.nonce)
      const isNativeFlow = order.maker.toLowerCase() === plsFlow || order.orderType === 'plsFlow'
      const hash = isNativeFlow
        ? await writeContractAsync({
            address: (order.sourceContract || live?.plsFlowContract) as `0x${string}`,
            abi: PLS_FLOW_ABI,
            functionName: 'cancelOrder',
            args: [nonce]
          })
        : await writeContractAsync({
            address: order.limitOrderContract as `0x${string}`,
            abi: LIMIT_ORDER_ABI,
            functionName: 'invalidateNonce',
            args: [nonce]
          })
      await client!.waitForTransactionReceipt({ hash })
      recordLocalTx({ hash, kind: 'limit-cancel', summary: `Cancel limit nonce ${order.nonce}`, at: Date.now() })
      setMsg('Cancel transaction confirmed. Switch will mark the order cancelled.')
      await refetch()
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Cancel failed')
    } finally {
      setBusy(null)
    }
  }

  if (!isConnected) return <p className="muted">Connect a wallet to see your Switch limit orders.</p>

  return (
    <section className="orders">
      <header>
        <h3>Open orders</h3>
        <select value={filter} onChange={(event) => setFilter(event.target.value as LimitOrderStatus | 'ALL')}>
          <option value="ACTIVE">Active</option>
          <option value="FILLED">Filled</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="EXPIRED">Expired</option>
          <option value="ALL">All</option>
        </select>
      </header>
      {isFetching ? <p>Refreshing…</p> : null}
      {error ? <p className="err">{error instanceof Error ? error.message : 'Could not load orders'}</p> : null}
      {msg ? <p>{msg}</p> : null}
      <ul>
        {(data?.orders ?? []).map((order) => {
          const filled = order.status === 'FILLED'
          return (
            <li key={order.id}>
              <div>
                <strong>
                  {tokenLabel(order.tokenIn, tokens)} → {tokenLabel(order.tokenOut, tokens)}
                </strong>
                <span>
                  {order.status} · filled {filled ? '100%' : '0%'}
                  {order.filledAmountIn ? ` (${order.filledAmountIn})` : ''}
                </span>
                <span>
                  Sell {formatRawAmount(BigInt(order.amountIn), 18, 4)} min-out {formatRawAmount(BigInt(order.minAmountOut), 18, 4)} ·
                  nonce {String(order.nonce)}
                </span>
                <span>
                  {order.deadline ? `Expires ${new Date(order.deadline * 1000).toLocaleString()}` : 'No expiry'}
                </span>
                <span>
                  Contract{' '}
                  <a href={`${EXPLORER_URL}/address/${order.limitOrderContract}`} target="_blank" rel="noopener noreferrer">
                    {shortenAddress(order.limitOrderContract)}
                  </a>
                  {order.filledTxHash ? (
                    <>
                      {' '}
                      · fill{' '}
                      <a href={`${EXPLORER_URL}/tx/${order.filledTxHash}`} target="_blank" rel="noopener noreferrer">
                        {shortenAddress(order.filledTxHash)}
                      </a>
                    </>
                  ) : null}
                </span>
              </div>
              {order.status === 'ACTIVE' ? (
                <button type="button" disabled={isPending || busy === order.id} onClick={() => void cancel(order)}>
                  {busy === order.id ? 'Cancelling…' : 'Cancel'}
                </button>
              ) : null}
            </li>
          )
        })}
      </ul>
      {data && data.orders.length === 0 ? <p>No orders with this filter.</p> : null}
      <style>{`
        .orders header { display: flex; justify-content: space-between; align-items: center; }
        .orders h3 { margin: 0; font-family: var(--font-display); }
        .orders ul { list-style: none; padding: 0; margin: 12px 0; display: grid; gap: 10px; }
        .orders li { display: flex; justify-content: space-between; gap: 12px; background: var(--surface-2); border: 1px solid var(--line); border-radius: 14px; padding: 12px; }
        .orders li span, .orders li strong { display: block; }
        .orders li span { font-size: 12px; color: var(--text-muted); }
        .orders select, .orders button { border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; background: var(--surface-3); color: var(--text); }
        .err { color: var(--danger); }
      `}</style>
    </section>
  )
}
