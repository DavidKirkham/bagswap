/** The Bridge tab always targets Ethereum in the wallet (source chain), whatever chain Swap is on. */
export const BRIDGE_PATH = '/bridge'

export function isBridgePath(pathname: string): boolean {
  return pathname === BRIDGE_PATH || pathname.startsWith(`${BRIDGE_PATH}/`)
}
