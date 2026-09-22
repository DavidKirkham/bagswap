import { defineChain } from 'viem'

export const PULSECHAIN_ID = 369 as const

export const DEFAULT_RPCS = [
  import.meta.env.VITE_PULSECHAIN_RPC,
  import.meta.env.VITE_PULSECHAIN_RPC_FALLBACK,
  'https://rpc.pulsechain.com',
  'https://pulsechain-rpc.publicnode.com',
  'https://rpc-pulsechain.g4mm4.io'
].filter((value, index, list): value is string => Boolean(value) && list.indexOf(value) === index)

/**
 * PulseX V2 on PulseChain mainnet.
 * Verified 2026-09-20 via public RPC eth_call against documented addresses:
 * - factory() on the router returned the factory below
 * - INIT_CODE_PAIR_HASH() returned the hash below
 * - getPair(WPLS, PLSX) returned a live pair
 * - allPairsLength on V2 factory was ~187k
 *
 * Sources cross-checked:
 * - https://hexpulse.info/docs/pulsex
 * - https://www.pulsechain.forum/t/common-pulsechain-addresses/416
 * - scan.pulsechain.com contract labels
 */
export const PULSEX_V2 = {
  router: '0x165C3410fC91EF562C50559f7d2289fEbed552d9' as const,
  factory: '0x29eA7545DEf87022BAdc76323F373EA1e707C523' as const,
  initCodeHash: '0x5dff1ac2d132f5ac2841294c6e9fc0ebafae8d447fac7996ef21c21112f411f1' as const
}

/**
 * PulseX V1 — documented LP fee-accounting bug; still quoted as a venue
 * because it has a large unique pair set. Swaps are simulated before send.
 */
export const PULSEX_V1 = {
  router: '0x98bf93ebf5c380C0e6Ae8e192A7e2AE08edAcc02' as const,
  factory: '0x1715a3E4A142d8b698131108995174F37aEBA10D' as const,
  initCodeHash: '0x59fffffddd756cba9095128e53f3291a6ba38b21e3df744936e7289326555d62' as const
}

export const WPLS_ADDRESS = '0xA1077a294dDE1B09bB078844df40758a5D0f9a27' as const
export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11' as const
export const EXPLORER_URL = 'https://scan.pulsechain.com'

export const pulsechain = defineChain({
  id: PULSECHAIN_ID,
  name: 'PulseChain',
  nativeCurrency: { name: 'Pulse', symbol: 'PLS', decimals: 18 },
  rpcUrls: {
    default: { http: DEFAULT_RPCS },
    public: { http: DEFAULT_RPCS }
  },
  blockExplorers: {
    default: { name: 'PulseScan', url: EXPLORER_URL }
  },
  contracts: {
    multicall3: { address: MULTICALL3 }
  }
})

export const INITIAL_ALLOWED_SLIPPAGE = 50
export const DEFAULT_DEADLINE_MINUTES = 20
export const BIPS_BASE = 10_000n

const RPC_STORAGE_KEY = 'bagswap.settings'

export function rpcListFromSettings(): string[] {
  let custom = ''
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(RPC_STORAGE_KEY)
      if (raw) custom = String((JSON.parse(raw) as { customRpc?: string }).customRpc ?? '').trim()
    }
  } catch {
    custom = ''
  }
  return [custom, ...DEFAULT_RPCS].filter((value, index, list) => Boolean(value) && list.indexOf(value) === index)
}
