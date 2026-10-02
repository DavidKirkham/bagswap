/**
 * POST /api/gas-drop/claim { ethTxHash } → send free PLS for gas once a bagswap.me bridge
 * has arrived on PulseChain. Everything is re-verified on-chain; see api/_lib/gasDropService.ts.
 */
import { GAS_DROP_REASONS } from '../../src/lib/gasDrop.js'
import { clientIp, depsFromEnv, json, readTxHash, sameOrigin } from '../_lib/gasDropHttp.js'
import { allowRequest, claimDrop, normalizeHash } from '../_lib/gasDropService.js'

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403)
  const ethTx = normalizeHash(await readTxHash(request))
  if (!ethTx) return json({ error: 'ethTxHash must be a 0x-prefixed 32-byte hash' }, 400)
  const deps = depsFromEnv()
  if (deps.store && !(await allowRequest(deps.store, clientIp(request), 'claim', deps.config.ipLimitPerHour, Date.now()))) {
    return json({ status: 'retry', reason: 'rate-limited', message: GAS_DROP_REASONS['rate-limited'].text }, 429)
  }
  try {
    return json(await claimDrop(deps, ethTx))
  } catch (err) {
    console.error(JSON.stringify({ event: 'gas-drop.claim-error', ethTx, error: err instanceof Error ? err.message.slice(0, 200) : 'unknown' }))
    return json({ status: 'retry', reason: 'unavailable', message: GAS_DROP_REASONS.unavailable.text }, 503)
  }
}
