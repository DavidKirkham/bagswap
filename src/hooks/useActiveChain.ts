import { useCallback, useSyncExternalStore } from 'react'
import { DEFAULT_CHAIN_ID, getNetwork, NETWORK_BY_ID } from '@/config/networks'

const KEY = 'bagswap.activeChainId'
const listeners = new Set<() => void>()

function read(): number {
  try {
    const raw = localStorage.getItem(KEY)
    const id = raw ? Number(raw) : DEFAULT_CHAIN_ID
    if (NETWORK_BY_ID.has(id)) return id
  } catch {
    /* ignore */
  }
  return DEFAULT_CHAIN_ID
}

let snapshot = read()

function emit() {
  snapshot = read()
  listeners.forEach((listener) => listener())
}

export function useActiveChainId() {
  const chainId = useSyncExternalStore(
    (onStoreChange) => {
      listeners.add(onStoreChange)
      return () => listeners.delete(onStoreChange)
    },
    () => snapshot,
    () => DEFAULT_CHAIN_ID
  )

  const setChainId = useCallback((id: number) => {
    if (!NETWORK_BY_ID.has(id)) return
    localStorage.setItem(KEY, String(id))
    emit()
  }, [])

  return { chainId, network: getNetwork(chainId), setChainId }
}
