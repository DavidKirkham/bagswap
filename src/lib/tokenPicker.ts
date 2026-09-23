import { currencyKey, isNativeListed, type ListedToken } from '@/config/tokens'

export type PickerBalance = {
  value: bigint
  formatted: string
  status: 'ready' | 'error' | 'loading'
}

function matchesQuery(token: ListedToken, query: string): boolean {
  if (!query) return true
  return (
    token.symbol.toLowerCase().includes(query) ||
    token.name.toLowerCase().includes(query) ||
    token.address.toLowerCase() === query
  )
}

function listRank(token: ListedToken, favs: string[], recents: string[]): number {
  const key = currencyKey(token)
  return (favs.includes(key) ? 0 : 1) + (recents.includes(key) ? 0 : 1)
}

function compareList(a: ListedToken, b: ListedToken, favs: string[], recents: string[]): number {
  const rank = listRank(a, favs, recents) - listRank(b, favs, recents)
  if (rank !== 0) return rank
  return a.symbol.localeCompare(b.symbol)
}

/**
 * Group tokens for the picker. Pinned (favorites) are listed first per chain
 * (currencyKey includes chainId). Wallet balances follow, then the rest.
 */
export function groupPickerTokens<T extends PickerBalance>(
  tokens: ListedToken[],
  query: string,
  balances: Map<string, T> | null,
  favs: string[],
  recents: string[]
): { pinned: ListedToken[]; wallet: ListedToken[]; rest: ListedToken[] } {
  const q = query.trim().toLowerCase()
  const matched = tokens.filter((token) => matchesQuery(token, q))
  const favSet = new Set(favs)
  const pinned = matched
    .filter((token) => favSet.has(currencyKey(token)))
    .sort((a, b) => {
      const ai = favs.indexOf(currencyKey(a))
      const bi = favs.indexOf(currencyKey(b))
      if (ai !== bi) return ai - bi
      return a.symbol.localeCompare(b.symbol)
    })
  const pinnedKeys = new Set(pinned.map((token) => currencyKey(token)))

  if (!balances) {
    const rest = matched
      .filter((token) => !pinnedKeys.has(currencyKey(token)))
      .sort((a, b) => compareList(a, b, favs, recents))
    return { pinned, wallet: [], rest }
  }

  const wallet: ListedToken[] = []
  const rest: ListedToken[] = []
  for (const token of matched) {
    if (pinnedKeys.has(currencyKey(token))) continue
    const balance = balances.get(currencyKey(token))
    if (balance?.status === 'ready' && balance.value > 0n) wallet.push(token)
    else rest.push(token)
  }

  wallet.sort((a, b) => {
    const native = (isNativeListed(a) ? 0 : 1) - (isNativeListed(b) ? 0 : 1)
    if (native !== 0) return native
    return a.symbol.localeCompare(b.symbol)
  })
  rest.sort((a, b) => compareList(a, b, favs, recents))
  return { pinned, wallet, rest }
}

export function pickerBalanceLabel(balance: PickerBalance | undefined): { text: string; muted: boolean } {
  if (!balance || balance.status === 'loading') return { text: '…', muted: true }
  if (balance.status === 'error') return { text: '—', muted: true }
  return { text: balance.formatted || '0', muted: balance.value === 0n }
}
