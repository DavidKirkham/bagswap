import type { BridgeDirection } from '../config/bridge.ts'

/** The Bridge tab targets its source chain in the wallet (Ethereum or PulseChain), whatever chain Swap is on. */
export const BRIDGE_PATH = '/bridge'
/** ?from=pulsechain selects PulseChain → Ethereum; anything else is Ethereum → PulseChain. */
export const BRIDGE_DIRECTION_PARAM = 'from'

export function isBridgePath(pathname: string): boolean {
  return pathname === BRIDGE_PATH || pathname.startsWith(`${BRIDGE_PATH}/`)
}

export function bridgeDirectionFromSearch(search: string | URLSearchParams): BridgeDirection {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search
  return params.get(BRIDGE_DIRECTION_PARAM)?.toLowerCase() === 'pulsechain' ? 'pls-to-eth' : 'eth-to-pls'
}

/** Chain the wallet must be on to start a transfer in this direction. */
export function bridgeSourceChainId(direction: BridgeDirection): 1 | 369 {
  return direction === 'pls-to-eth' ? 369 : 1
}
