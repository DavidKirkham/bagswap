import { useCallback, useSyncExternalStore } from 'react'
import { DEFAULT_DEADLINE_MINUTES, INITIAL_ALLOWED_SLIPPAGE } from '@/config/chain'

type Settings = {
  slippageBips: number
  deadlineMinutes: number
  expertMode: boolean
  customRpc: string
  unlimitedApproval: boolean
}

const KEY = 'bagswap.settings'
const listeners = new Set<() => void>()

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) {
      return {
        slippageBips: INITIAL_ALLOWED_SLIPPAGE,
        deadlineMinutes: DEFAULT_DEADLINE_MINUTES,
        expertMode: false,
        customRpc: '',
        unlimitedApproval: false
      }
    }
    const parsed = JSON.parse(raw) as Partial<Settings>
    return {
      slippageBips: Number(parsed.slippageBips) || INITIAL_ALLOWED_SLIPPAGE,
      deadlineMinutes: Number(parsed.deadlineMinutes) || DEFAULT_DEADLINE_MINUTES,
      expertMode: Boolean(parsed.expertMode),
      customRpc: typeof parsed.customRpc === 'string' ? parsed.customRpc : '',
      unlimitedApproval: Boolean(parsed.unlimitedApproval)
    }
  } catch {
    return {
      slippageBips: INITIAL_ALLOWED_SLIPPAGE,
      deadlineMinutes: DEFAULT_DEADLINE_MINUTES,
      expertMode: false,
      customRpc: '',
      unlimitedApproval: false
    }
  }
}

let snapshot = read()

function emit() {
  snapshot = read()
  listeners.forEach((listener) => listener())
}

export function useSettings() {
  const settings = useSyncExternalStore(
    (onStoreChange) => {
      listeners.add(onStoreChange)
      return () => listeners.delete(onStoreChange)
    },
    () => snapshot,
    () => snapshot
  )

  const update = useCallback((patch: Partial<Settings>) => {
    const next = { ...read(), ...patch }
    localStorage.setItem(KEY, JSON.stringify(next))
    emit()
  }, [])

  return { ...settings, update }
}
