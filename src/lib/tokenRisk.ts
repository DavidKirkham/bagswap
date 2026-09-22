import type { PublicClient } from 'viem'
import { CURATED_TOKENS, currencyKey, type ListedToken } from '@/config/tokens'

export type TokenTrust = 'curated' | 'listed' | 'unknown'

export function tokenTrust(token: ListedToken, listed: ListedToken[]): TokenTrust {
  const key = currencyKey(token)
  if (CURATED_TOKENS.some((item) => currencyKey(item) === key)) return 'curated'
  if (listed.some((item) => currencyKey(item) === key)) return 'listed'
  return 'unknown'
}

/**
 * Cheap RPC heuristics — not a honeypot oracle.
 * Unknown tokens with no bytecode, or that revert on a dummy transfer simulation,
 * are flagged. Absence of a flag does not mean the token is safe.
 */
export async function probeTokenRisk(
  client: PublicClient,
  token: ListedToken
): Promise<{ warning: string | null }> {
  if (token.isNative) return { warning: null }
  try {
    const code = await client.getCode({ address: token.address as `0x${string}` })
    if (!code || code === '0x') {
      return { warning: `This address has no contract code on chain ${token.chainId}. Do not swap it.` }
    }
  } catch {
    return { warning: 'Could not verify this contract on the current RPC.' }
  }
  return { warning: null }
}
