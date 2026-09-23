import type { ListedToken } from '@/config/tokens'
import { isNativeListed } from '@/config/tokens'

type Eip1193Request = (args: { method: string; params?: unknown }) => Promise<unknown>

/**
 * EIP-747 wallet_watchAsset — one-tap “Add TOKEN to wallet” after a successful swap.
 * Native coins cannot be watched. User rejection is silent (do not spam retries).
 */
export async function watchListedToken(
  request: Eip1193Request,
  token: ListedToken,
  image?: string
): Promise<'added' | 'rejected' | 'unsupported' | 'skipped'> {
  if (isNativeListed(token)) return 'skipped'
  const options = {
    address: token.address,
    symbol: token.symbol.slice(0, 11),
    decimals: Number(token.decimals),
    ...(image ? { image } : {})
  }
  try {
    // MetaMask / most EIP-1193 wallets expect a single object param (not an array).
    const ok = await request({
      method: 'wallet_watchAsset',
      params: { type: 'ERC20', options }
    })
    return ok === false ? 'rejected' : 'added'
  } catch (err) {
    const code =
      typeof err === 'object' && err && 'code' in err ? Number((err as { code: unknown }).code) : 0
    if (code === 4001 || code === 4100) return 'rejected'
    if (code === -32601) return 'unsupported'
    const message = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase()
    if (message.includes('reject') || message.includes('denied') || message.includes('cancel')) {
      return 'rejected'
    }
    if (message.includes('not support') || message.includes('does not exist') || message.includes('invalid')) {
      return 'unsupported'
    }
    throw err
  }
}
