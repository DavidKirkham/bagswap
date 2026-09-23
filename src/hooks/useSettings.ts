import { useCallback, useSyncExternalStore } from 'react'
import { DEFAULT_DEADLINE_MINUTES, INITIAL_ALLOWED_SLIPPAGE } from '@/config/chain'

/** Soft cap without expert mode (percent * 100). Expert may go up to MAX_EXPERT_SLIPPAGE_BIPS. */
export const MAX_DEFAULT_SLIPPAGE_BIPS = 1500
export const MAX_EXPERT_SLIPPAGE_BIPS = 5000

type Settings = {
  slippageBips: number
  deadlineMinutes: number
  expertMode: boolean
  customRpc: string
  unlimitedApproval: boolean
}

const KEY = 'bagswap.settings'
const listeners = new Set<() => void>()

export function normalizeCustomRpc(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return ''
    // Prefer https; allow http only for localhost (dev).
    if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
      return ''
    }
    return url.toString().replace(/\/$/, '')
  } catch {
    return ''
  }
}

function clampSlippage(bips: number, expertMode: boolean): number {
  if (!Number.isFinite(bips) || bips < 0) return INITIAL_ALLOWED_SLIPPAGE
  const max = expertMode ? MAX_EXPERT_SLIPPAGE_BIPS : MAX_DEFAULT_SLIPPAGE_BIPS
  return Math.min(max, Math.floor(bips))
}

function read(): Settings {
  const defaults: Settings = {
    slippageBips: INITIAL_ALLOWED_SLIPPAGE,
    deadlineMinutes: DEFAULT_DEADLINE_MINUTES,
    expertMode: false,
    customRpc: '',
    unlimitedApproval: false
  }
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<Settings>
    const expertMode = Boolean(parsed.expertMode)
    return {
      slippageBips: clampSlippage(Number(parsed.slippageBips) || INITIAL_ALLOWED_SLIPPAGE, expertMode),
      deadlineMinutes: Number(parsed.deadlineMinutes) || DEFAULT_DEADLINE_MINUTES,
      expertMode,
      customRpc: typeof parsed.customRpc === 'string' ? normalizeCustomRpc(parsed.customRpc) : '',
      unlimitedApproval: Boolean(parsed.unlimitedApproval)
    }
  } catch {
    return defaults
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
    const current = read()
    const nextExpert = patch.expertMode ?? current.expertMode
    const next: Settings = {
      ...current,
      ...patch,
      expertMode: nextExpert,
      customRpc:
        patch.customRpc !== undefined ? normalizeCustomRpc(patch.customRpc) : current.customRpc,
      slippageBips: clampSlippage(
        patch.slippageBips !== undefined ? patch.slippageBips : current.slippageBips,
        nextExpert
      )
    }
    localStorage.setItem(KEY, JSON.stringify(next))
    emit()
  }, [])

  return { ...settings, update }
}
