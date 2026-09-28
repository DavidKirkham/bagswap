/**
 * GET /api/gas-drop/status[?recipient=0x…] → whether the offer is on, the drop size and the
 * minimum, plus an optional pre-check for a recipient. Never exposes the drop wallet.
 */
import { clientIp, depsFromEnv, json } from '../_lib/gasDropHttp.js'
import { allowRequest, gasDropStatus } from '../_lib/gasDropService.js'

export async function GET(request: Request): Promise<Response> {
  const deps = depsFromEnv()
  const recipient = new URL(request.url).searchParams.get('recipient')
  if (recipient && deps.store && !(await allowRequest(deps.store, clientIp(request), 'status', 120, Date.now()))) {
    return json({ offer: 'paused', dropPls: '0', minUsd: deps.config.minUsd }, 429)
  }
  try {
    const body = await gasDropStatus(deps, recipient)
    return json(body, 200, recipient ? 'private, no-store' : 'public, max-age=0, s-maxage=30')
  } catch {
    return json({ offer: 'paused', dropPls: '0', minUsd: deps.config.minUsd }, 200, 'public, max-age=0, s-maxage=15')
  }
}
