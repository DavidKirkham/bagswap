/**
 * POST /api/gas-drop/register { ethTxHash } → queue a just-sent bridge so the scheduled
 * sweep can finish it if the page is closed before the transfer arrives. Only a trigger;
 * nothing is trusted until the claim re-verifies on-chain.
 */
import { GAS_DROP_REASONS } from '../../src/lib/gasDrop.js'
import { clientIp, depsFromEnv, json, readTxHash, sameOrigin } from '../_lib/gasDropHttp.js'
import { allowRequest, normalizeHash, registerBridge } from '../_lib/gasDropService.js'

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403)
  const ethTx = normalizeHash(await readTxHash(request))
  if (!ethTx) return json({ error: 'ethTxHash must be a 0x-prefixed 32-byte hash' }, 400)
  const deps = depsFromEnv()
  if (deps.store && !(await allowRequest(deps.store, clientIp(request), 'register', deps.config.ipLimitPerHour, Date.now()))) {
    return json({ queued: false, reason: 'rate-limited', message: GAS_DROP_REASONS['rate-limited'].text }, 429)
  }
  try {
    return json(await registerBridge(deps, ethTx))
  } catch {
    return json({ queued: false, reason: 'unavailable' }, 503)
  }
}
