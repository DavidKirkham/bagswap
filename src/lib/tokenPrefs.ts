import { currencyKey, type ListedToken } from '@/config/tokens'

const FAV_KEY = 'bagswap.token.favorites'
const REC_KEY = 'bagswap.token.recents'

function readList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key)
    const parsed = raw ? (JSON.parse(raw) as string[]) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function favoriteKeys(): string[] {
  return readList(FAV_KEY)
}

export function recentKeys(): string[] {
  return readList(REC_KEY)
}

export function toggleFavorite(token: ListedToken) {
  const key = currencyKey(token)
  const current = readList(FAV_KEY)
  const next = current.includes(key) ? current.filter((item) => item !== key) : [key, ...current]
  localStorage.setItem(FAV_KEY, JSON.stringify(next))
}

export function pushRecent(token: ListedToken) {
  const key = currencyKey(token)
  const next = [key, ...readList(REC_KEY).filter((item) => item !== key)].slice(0, 8)
  localStorage.setItem(REC_KEY, JSON.stringify(next))
}
