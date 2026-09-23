/**
 * Recent swaps for a connected wallet — on-chain first (BagSwapFeeRouter
 * SwapExecuted + PulseX-style pair Swap events), merged with local tx log.
 * No paid explorer APIs.
 */
import { decodeEventLog, type Log, type PublicClient } from 'viem'
import { FACTORY_ABI, PAIR_ABI } from '@/config/abis'
import { PULSECHAIN_ID, WPLS_ADDRESS } from '@/config/chain'
import { FEE_ROUTER_ABI, getFeeRouterAddress } from '@/config/feeRouter'
import { explorerTxUrl } from '@/config/networks'
import { CURATED_TOKENS, isNativeListed, type ListedToken } from '@/config/tokens'
import { PULSE_VENUES } from '@/config/venues'
import { shortenAddress } from '@/lib/currency'
import { listLocalTx } from '@/lib/txLog'

/** Uniswap V2 / PulseX pair Swap — `to` is indexed so we can filter by recipient. */
const PAIR_SWAP_EVENT = {
  type: 'event',
  name: 'Swap',
  inputs: [
    { name: 'sender', type: 'address', indexed: true },
    { name: 'amount0In', type: 'uint256', indexed: false },
    { name: 'amount1In', type: 'uint256', indexed: false },
    { name: 'amount0Out', type: 'uint256', indexed: false },
    { name: 'amount1Out', type: 'uint256', indexed: false },
    { name: 'to', type: 'address', indexed: true }
  ]
} as const

const FEE_SWAP_EVENT = {
  type: 'event',
  name: 'SwapExecuted',
  inputs: [
    { name: 'payer', type: 'address', indexed: true },
    { name: 'router', type: 'address', indexed: true },
    { name: 'recipient', type: 'address', indexed: true },
    { name: 'tokenIn', type: 'address', indexed: false },
    { name: 'tokenOut', type: 'address', indexed: false },
    { name: 'amountIn', type: 'uint256', indexed: false },
    { name: 'netIn', type: 'uint256', indexed: false },
    { name: 'amountOut', type: 'uint256', indexed: false }
  ]
} as const

export type RecentSwap = {
  hash: `0x${string}`
  at: number
  pairSummary: string
  explorerUrl: string
  source: 'fee-router' | 'pair' | 'local'
}

const LOOKBACK_BLOCKS = 25_000n // ~1 day on PulseChain (~3s blocks)
const MAX_ROWS = 8

function symbolFor(address: string, tokens: ListedToken[]): string {
  const lower = address.toLowerCase()
  if (lower === WPLS_ADDRESS.toLowerCase()) return 'WPLS'
  const hit = tokens.find((t) => !t.isNative && t.address.toLowerCase() === lower)
  if (hit) return hit.symbol
  return shortenAddress(address)
}

async function resolveCuratedPairs(client: PublicClient): Promise<`0x${string}`[]> {
  const tokens = CURATED_TOKENS.filter((t) => t.chainId === PULSECHAIN_ID && !isNativeListed(t))
  const bases = [WPLS_ADDRESS as `0x${string}`, ...tokens.slice(0, 12).map((t) => t.address as `0x${string}`)]
  const uniqueBases = [...new Set(bases.map((a) => a.toLowerCase()))] as `0x${string}`[]
  const pairs: [`0x${string}`, `0x${string}`][] = []
  for (let i = 0; i < uniqueBases.length; i += 1) {
    for (let j = i + 1; j < Math.min(uniqueBases.length, i + 6); j += 1) {
      pairs.push([uniqueBases[i], uniqueBases[j]])
    }
  }
  const capped = pairs.slice(0, 40)
  const found = new Set<string>()
  for (const venue of PULSE_VENUES.slice(0, 2)) {
    const results = await client.multicall({
      allowFailure: true,
      contracts: capped.map(([a, b]) => ({
        address: venue.factory,
        abi: FACTORY_ABI,
        functionName: 'getPair' as const,
        args: [a, b]
      }))
    })
    results.forEach((result) => {
      if (result.status !== 'success' || !result.result) return
      const addr = String(result.result).toLowerCase()
      if (addr === '0x0000000000000000000000000000000000000000') return
      found.add(addr)
    })
  }
  return [...found] as `0x${string}`[]
}

async function logsWithLookback(
  client: PublicClient,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params: any
): Promise<Log[]> {
  const latest = await client.getBlockNumber()
  const fromBlock = latest > LOOKBACK_BLOCKS ? latest - LOOKBACK_BLOCKS : 0n
  try {
    return (await client.getLogs({ ...params, fromBlock, toBlock: latest })) as Log[]
  } catch {
    const short = latest > 8_000n ? latest - 8_000n : 0n
    try {
      return (await client.getLogs({ ...params, fromBlock: short, toBlock: latest })) as Log[]
    } catch {
      return []
    }
  }
}

async function blockTimes(client: PublicClient, blockNumbers: bigint[]): Promise<Map<string, number>> {
  const unique = [...new Set(blockNumbers.map((b) => b.toString()).filter((k) => k !== '0'))].slice(0, 40)
  const map = new Map<string, number>()
  await Promise.all(
    unique.map(async (key) => {
      try {
        const block = await client.getBlock({ blockNumber: BigInt(key) })
        map.set(key, Number(block.timestamp) * 1000)
      } catch {
        map.set(key, Date.now())
      }
    })
  )
  return map
}

export async function fetchRecentSwaps(args: {
  client: PublicClient
  chainId: number
  account: `0x${string}`
  tokens: ListedToken[]
}): Promise<RecentSwap[]> {
  const { client, chainId, account, tokens } = args
  const rows: RecentSwap[] = []
  const seen = new Set<string>()

  function push(row: RecentSwap) {
    const key = row.hash.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    rows.push(row)
  }

  if (chainId === PULSECHAIN_ID) {
    const feeRouter = getFeeRouterAddress()
    if (feeRouter) {
      const feeLogs = await logsWithLookback(client, {
        address: feeRouter,
        event: FEE_SWAP_EVENT,
        args: { payer: account }
      })
      const times = await blockTimes(
        client,
        feeLogs.map((log) => log.blockNumber ?? 0n)
      )
      for (const log of feeLogs) {
        if (!log.transactionHash || log.blockNumber == null) continue
        try {
          const decoded = decodeEventLog({
            abi: FEE_ROUTER_ABI,
            data: log.data,
            topics: log.topics
          })
          if (decoded.eventName !== 'SwapExecuted') continue
          push({
            hash: log.transactionHash,
            at: times.get(log.blockNumber.toString()) ?? Date.now(),
            pairSummary: `${symbolFor(String(decoded.args.tokenIn), tokens)} → ${symbolFor(String(decoded.args.tokenOut), tokens)}`,
            explorerUrl: explorerTxUrl(chainId, log.transactionHash),
            source: 'fee-router'
          })
        } catch {
          /* skip */
        }
      }
    }

    try {
      const pairs = await resolveCuratedPairs(client)
      if (pairs.length) {
        const pairLogs = await logsWithLookback(client, {
          address: pairs,
          event: PAIR_SWAP_EVENT,
          args: { to: account }
        })
        const times = await blockTimes(
          client,
          pairLogs.map((log) => log.blockNumber ?? 0n)
        )
        const meta = new Map<string, { t0: string; t1: string }>()
        for (const log of pairLogs) {
          if (!log.transactionHash || log.blockNumber == null) continue
          const pair = log.address.toLowerCase()
          if (!meta.has(pair)) {
            try {
              const [t0, t1] = await Promise.all([
                client.readContract({ address: log.address, abi: PAIR_ABI, functionName: 'token0' }),
                client.readContract({ address: log.address, abi: PAIR_ABI, functionName: 'token1' })
              ])
              meta.set(pair, { t0: String(t0), t1: String(t1) })
            } catch {
              meta.set(pair, { t0: '', t1: '' })
            }
          }
          const m = meta.get(pair)!
          let decoded
          try {
            decoded = decodeEventLog({ abi: [PAIR_SWAP_EVENT], data: log.data, topics: log.topics })
          } catch {
            continue
          }
          if (decoded.eventName !== 'Swap') continue
          const from = (decoded.args.amount0In as bigint) > 0n ? m.t0 : m.t1
          const toTok = (decoded.args.amount0Out as bigint) > 0n ? m.t0 : m.t1
          if (!from || !toTok) continue
          push({
            hash: log.transactionHash,
            at: times.get(log.blockNumber.toString()) ?? Date.now(),
            pairSummary: `${symbolFor(from, tokens)} → ${symbolFor(toTok, tokens)}`,
            explorerUrl: explorerTxUrl(chainId, log.transactionHash),
            source: 'pair'
          })
        }
      }
    } catch {
      /* pair scan optional */
    }
  }

  for (const tx of listLocalTx()) {
    if (tx.kind !== 'swap') continue
    push({
      hash: tx.hash,
      at: tx.at,
      pairSummary: tx.summary.replace(/^Aggregator swap\s+/i, '').replace(/^Swap\s+/i, ''),
      explorerUrl: explorerTxUrl(chainId, tx.hash),
      source: 'local'
    })
  }

  return rows.sort((a, b) => b.at - a.at).slice(0, MAX_ROWS)
}

export function formatSwapTime(at: number): string {
  const delta = Date.now() - at
  if (delta < 60_000) return 'just now'
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`
  try {
    return new Date(at).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  } catch {
    return new Date(at).toISOString()
  }
}
