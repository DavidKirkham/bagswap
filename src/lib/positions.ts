/**
 * Discover PulseChain V2 LP positions by probing known factories for
 * getPair among listed tokens, then reading LP balanceOf(owner).
 *
 * PulseX V2 has ~187k pairs, so a full allPairs scan is not practical in
 * the browser. We combinatorially check curated + listed tokens (capped)
 * across PulseX V1/V2, 9inch V2, and SparkSwap V2.
 */
import { getAddress, isAddress, zeroAddress, type PublicClient } from 'viem'
import { FACTORY_ABI, PAIR_ABI } from '@/config/abis'
import { PULSECHAIN_ID, WPLS_ADDRESS } from '@/config/chain'
import { getNetwork } from '@/config/networks'
import {
  BASES_TO_CHECK_TRADES_AGAINST,
  CURATED_TOKENS,
  isNativeListed,
  wrappedListed,
  type ListedToken
} from '@/config/tokens'
import { PULSE_VENUES, type PulseVenue } from '@/config/venues'

export const LP_SCAN_TOKEN_CAP = 22
const MULTICALL_CHUNK = 350

export type LpPosition = {
  id: string
  pair: `0x${string}`
  venue: PulseVenue
  token0: ListedToken
  token1: ListedToken
  reserve0: bigint
  reserve1: bigint
  totalSupply: bigint
  lpBalance: bigint
}

function checksum(address: string): `0x${string}` {
  return getAddress(address)
}

export function isWplsAddress(address: string): boolean {
  return address.toLowerCase() === WPLS_ADDRESS.toLowerCase()
}

export function displaySymbol(token: ListedToken): string {
  return isWplsAddress(token.address) ? 'PLS' : token.symbol
}

export function pooledAmount(lpBalance: bigint, reserve: bigint, totalSupply: bigint): bigint {
  if (totalSupply === 0n || lpBalance === 0n) return 0n
  return (lpBalance * reserve) / totalSupply
}

export function poolShareLabel(lpBalance: bigint, totalSupply: bigint): string {
  if (totalSupply === 0n || lpBalance === 0n) return '0%'
  const ppm = (lpBalance * 1_000_000n) / totalSupply
  if (ppm === 0n) return '<0.0001%'
  const pct = Number(ppm) / 10_000
  if (pct < 0.01) return '<0.01%'
  return `${pct.toFixed(pct >= 1 ? 2 : 4)}%`
}

export function withdrawPreview(position: LpPosition, liquidity: bigint): { amount0: bigint; amount1: bigint } {
  return {
    amount0: pooledAmount(liquidity, position.reserve0, position.totalSupply),
    amount1: pooledAmount(liquidity, position.reserve1, position.totalSupply)
  }
}

export function candidatePoolTokens(listed: ListedToken[]): ListedToken[] {
  const map = new Map<string, ListedToken>()
  const put = (token: ListedToken) => {
    if (isNativeListed(token)) {
      const wrapped = wrappedListed(getNetwork(PULSECHAIN_ID))
      if (wrapped) map.set(wrapped.address.toLowerCase(), wrapped)
      return
    }
    if (!isAddress(token.address)) return
    const address = checksum(token.address)
    if (!map.has(address.toLowerCase())) {
      map.set(address.toLowerCase(), { ...token, chainId: PULSECHAIN_ID, address })
    }
  }
  CURATED_TOKENS.forEach(put)
  BASES_TO_CHECK_TRADES_AGAINST.forEach((token) =>
    put({
      chainId: PULSECHAIN_ID,
      address: token.address,
      symbol: token.symbol ?? 'TOKEN',
      name: token.name ?? token.symbol ?? 'Token',
      decimals: token.decimals,
      source: 'curated'
    })
  )
  listed.forEach(put)
  const ordered = [...map.values()]
  const wpls = ordered.find((token) => isWplsAddress(token.address))
  const rest = ordered.filter((token) => !isWplsAddress(token.address))
  return (wpls ? [wpls, ...rest] : rest).slice(0, LP_SCAN_TOKEN_CAP)
}

function uniquePairs(tokens: ListedToken[]): [ListedToken, ListedToken][] {
  const pairs: [ListedToken, ListedToken][] = []
  for (let i = 0; i < tokens.length; i += 1) {
    for (let j = i + 1; j < tokens.length; j += 1) {
      pairs.push([tokens[i], tokens[j]])
    }
  }
  return pairs
}

type CallOk<T> = { status: 'success'; result: T }
type CallFail = { status: 'failure'; error?: unknown }
type CallResult<T = unknown> = CallOk<T> | CallFail

async function multicallAll(client: PublicClient, contracts: unknown[]): Promise<CallResult[]> {
  const out: CallResult[] = []
  for (let i = 0; i < contracts.length; i += MULTICALL_CHUNK) {
    const chunk = contracts.slice(i, i + MULTICALL_CHUNK)
    const part = await client.multicall({ allowFailure: true, contracts: chunk as never })
    out.push(...(part as CallResult[]))
  }
  return out
}

function lookupToken(address: string, listed: ListedToken[]): ListedToken {
  const lower = address.toLowerCase()
  const hit = listed.find((token) => token.address.toLowerCase() === lower)
  if (hit) return { ...hit, address: checksum(hit.address) }
  return {
    chainId: PULSECHAIN_ID,
    address: checksum(address),
    symbol: `${address.slice(0, 4)}…${address.slice(-4)}`,
    name: 'Unknown token',
    decimals: 18,
    source: 'imported'
  }
}

export async function discoverLpPositions(
  client: PublicClient,
  owner: `0x${string}`,
  listed: ListedToken[]
): Promise<LpPosition[]> {
  const tokens = candidatePoolTokens(listed)
  const combos = uniquePairs(tokens)
  if (combos.length === 0) return []

  const pairJobs = PULSE_VENUES.flatMap((venue) =>
    combos.map((combo) => ({
      venue,
      tokenA: combo[0],
      tokenB: combo[1],
      contract: {
        address: venue.factory,
        abi: FACTORY_ABI,
        functionName: 'getPair' as const,
        args: [combo[0].address as `0x${string}`, combo[1].address as `0x${string}`] as const
      }
    }))
  )

  const pairResults = await multicallAll(
    client,
    pairJobs.map((job) => job.contract)
  )

  const live: { venue: PulseVenue; tokenA: ListedToken; tokenB: ListedToken; pair: `0x${string}` }[] = []
  const seen = new Set<string>()
  pairResults.forEach((result, index) => {
    if (result.status !== 'success') return
    const pair = result.result as `0x${string}`
    if (!pair || pair === zeroAddress) return
    const job = pairJobs[index]
    const key = `${job.venue.id}:${pair.toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    live.push({ venue: job.venue, tokenA: job.tokenA, tokenB: job.tokenB, pair })
  })
  if (live.length === 0) return []

  const meta = await multicallAll(
    client,
    live.flatMap(({ pair }) => [
      { address: pair, abi: PAIR_ABI, functionName: 'balanceOf' as const, args: [owner] as const },
      { address: pair, abi: PAIR_ABI, functionName: 'token0' as const },
      { address: pair, abi: PAIR_ABI, functionName: 'getReserves' as const },
      { address: pair, abi: PAIR_ABI, functionName: 'totalSupply' as const }
    ])
  )

  const catalog = candidatePoolTokens(listed)
  const positions: LpPosition[] = []
  live.forEach((entry, index) => {
    const balRes = meta[index * 4]
    const token0Res = meta[index * 4 + 1]
    const reserveRes = meta[index * 4 + 2]
    const supplyRes = meta[index * 4 + 3]
    if (
      balRes.status !== 'success' ||
      token0Res.status !== 'success' ||
      reserveRes.status !== 'success' ||
      supplyRes.status !== 'success'
    ) {
      return
    }
    const lpBalance = (balRes as CallOk<bigint>).result
    if (lpBalance === 0n) return
    const token0Addr = String((token0Res as CallOk<string>).result).toLowerCase()
    const [reserve0, reserve1] = (reserveRes as CallOk<readonly [bigint, bigint, number]>).result
    const totalSupply = (supplyRes as CallOk<bigint>).result
    const token0 = lookupToken(token0Addr, catalog)
    const token1Addr =
      token0Addr === entry.tokenA.address.toLowerCase()
        ? entry.tokenB.address
        : entry.tokenA.address
    positions.push({
      id: `${entry.venue.id}:${entry.pair.toLowerCase()}`,
      pair: entry.pair,
      venue: entry.venue,
      token0,
      token1: lookupToken(token1Addr, catalog),
      reserve0,
      reserve1,
      totalSupply,
      lpBalance
    })
  })

  positions.sort((a, b) => (a.lpBalance === b.lpBalance ? 0 : a.lpBalance > b.lpBalance ? -1 : 1))
  return positions
}
