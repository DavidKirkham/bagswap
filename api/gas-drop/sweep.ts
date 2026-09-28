/**
 * GET /api/gas-drop/sweep — Vercel Cron backstop (see vercel.json "crons"). Retries queued
 * bridges whose page was closed before the transfer arrived. Only runs with the cron secret
 * (Vercel sends `Authorization: Bearer $CRON_SECRET`).
 */
import { timingSafeEqual } from 'node:crypto'
import { depsFromEnv, json } from '../_lib/gasDropHttp.js'
import { sweepPending } from '../_lib/gasDropService.js'

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET ?? ''
  if (secret.length < 16) return false
  const got = Buffer.from(request.headers.get('authorization') ?? '')
  const want = Buffer.from(`Bearer ${secret}`)
  return got.length === want.length && timingSafeEqual(got, want)
}

export async function GET(request: Request): Promise<Response> {
  if (!authorized(request)) return json({ error: 'unauthorized' }, 401)
  const summary = await sweepPending(depsFromEnv())
  console.log(JSON.stringify({ event: 'gas-drop.sweep', ...summary }))
  return json(summary)
}
