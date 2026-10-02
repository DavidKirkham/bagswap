/**
 * State for the gas drop: idempotency records, one-per-wallet claims, daily / lifetime
 * counters, the send lock, the pending queue and IP rate limits.
 *
 * GasDropStore is the only thing the service talks to. Two implementations:
 *  - UpstashStore: Upstash Redis REST API (what the Vercel Marketplace "Upstash for Redis"
 *    integration injects as KV_REST_API_URL / KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_*).
 *  - MemoryStore: in-process, for tests and local runs only.
 * No store configured → storeFromEnv() returns null and the offer stays off (fails closed).
 */

export type SetOptions = { nx?: boolean; ttlMs?: number }

export interface GasDropStore {
  get(key: string): Promise<string | null>
  /** Returns true when the value was written (false when NX and the key existed). */
  set(key: string, value: string, opts?: SetOptions): Promise<boolean>
  del(key: string): Promise<void>
  /** Delete only if the current value equals `value` (lock release). */
  delIfEquals(key: string, value: string): Promise<boolean>
  /** Atomic integer add; sets a TTL when the key is created. */
  incrBy(key: string, by: number, ttlMs?: number): Promise<number>
  zadd(key: string, score: number, member: string, opts?: { nx?: boolean }): Promise<void>
  zrangeByScore(key: string, min: number, max: number, limit: number): Promise<string[]>
  zrem(key: string, member: string): Promise<void>
  zcard(key: string): Promise<number>
}

// ------------------------------------------------------------------ Upstash (REST)

type UpstashReply = { result?: unknown; error?: string }

const DEL_IF_EQUALS = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end"
const INCR_WITH_TTL =
  "local v = redis.call('incrby', KEYS[1], ARGV[1]) if tonumber(ARGV[2]) > 0 and redis.call('pttl', KEYS[1]) < 0 then redis.call('pexpire', KEYS[1], ARGV[2]) end return v"

export class UpstashStore implements GasDropStore {
  private readonly url: string
  private readonly token: string
  private readonly fetchImpl: typeof fetch

  constructor(url: string, token: string, fetchImpl: typeof fetch = fetch) {
    this.url = url
    this.token = token
    this.fetchImpl = fetchImpl
  }

  private async cmd(args: (string | number)[]): Promise<unknown> {
    const res = await this.fetchImpl(this.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args.map(String)),
      signal: AbortSignal.timeout(5_000)
    })
    const body = (await res.json().catch(() => ({}))) as UpstashReply
    if (!res.ok || body.error) throw new Error(`store error ${res.status}: ${body.error ?? 'unknown'}`)
    return body.result ?? null
  }

  async get(key: string) {
    const v = await this.cmd(['GET', key])
    return typeof v === 'string' ? v : null
  }

  async set(key: string, value: string, opts: SetOptions = {}) {
    const args: (string | number)[] = ['SET', key, value]
    if (opts.nx) args.push('NX')
    if (opts.ttlMs) args.push('PX', Math.ceil(opts.ttlMs))
    return (await this.cmd(args)) === 'OK'
  }

  async del(key: string) {
    await this.cmd(['DEL', key])
  }

  async delIfEquals(key: string, value: string) {
    return Number(await this.cmd(['EVAL', DEL_IF_EQUALS, 1, key, value])) === 1
  }

  async incrBy(key: string, by: number, ttlMs = 0) {
    return Number(await this.cmd(['EVAL', INCR_WITH_TTL, 1, key, Math.trunc(by), Math.ceil(ttlMs)]))
  }

  async zadd(key: string, score: number, member: string, opts: { nx?: boolean } = {}) {
    await this.cmd(opts.nx ? ['ZADD', key, 'NX', score, member] : ['ZADD', key, score, member])
  }

  async zrangeByScore(key: string, min: number, max: number, limit: number) {
    const v = await this.cmd(['ZRANGE', key, min, max, 'BYSCORE', 'LIMIT', 0, limit])
    return Array.isArray(v) ? v.map(String) : []
  }

  async zrem(key: string, member: string) {
    await this.cmd(['ZREM', key, member])
  }

  async zcard(key: string) {
    return Number(await this.cmd(['ZCARD', key]))
  }
}

// ------------------------------------------------------------------ memory (tests)

export class MemoryStore implements GasDropStore {
  private values = new Map<string, { value: string; expires: number | null }>()
  private zsets = new Map<string, Map<string, number>>()
  private readonly now: () => number

  constructor(now: () => number = Date.now) {
    this.now = now
  }

  private live(key: string) {
    const hit = this.values.get(key)
    if (!hit) return null
    if (hit.expires != null && hit.expires <= this.now()) {
      this.values.delete(key)
      return null
    }
    return hit
  }

  async get(key: string) {
    return this.live(key)?.value ?? null
  }

  async set(key: string, value: string, opts: SetOptions = {}) {
    if (opts.nx && this.live(key)) return false
    this.values.set(key, { value, expires: opts.ttlMs ? this.now() + opts.ttlMs : null })
    return true
  }

  async del(key: string) {
    this.values.delete(key)
  }

  async delIfEquals(key: string, value: string) {
    if (this.live(key)?.value !== value) return false
    this.values.delete(key)
    return true
  }

  async incrBy(key: string, by: number, ttlMs = 0) {
    const hit = this.live(key)
    const next = (hit ? Number(hit.value) : 0) + Math.trunc(by)
    const expires = hit ? hit.expires : ttlMs > 0 ? this.now() + ttlMs : null
    this.values.set(key, { value: String(next), expires })
    return next
  }

  async zadd(key: string, score: number, member: string, opts: { nx?: boolean } = {}) {
    const set = this.zsets.get(key) ?? new Map<string, number>()
    if (!(opts.nx && set.has(member))) set.set(member, score)
    this.zsets.set(key, set)
  }

  async zrangeByScore(key: string, min: number, max: number, limit: number) {
    return [...(this.zsets.get(key) ?? new Map<string, number>()).entries()]
      .filter(([, score]) => score >= min && score <= max)
      .sort((a, b) => a[1] - b[1])
      .slice(0, limit)
      .map(([member]) => member)
  }

  async zrem(key: string, member: string) {
    this.zsets.get(key)?.delete(member)
  }

  async zcard(key: string) {
    return this.zsets.get(key)?.size ?? 0
  }
}

// ------------------------------------------------------------------ env

export function storeFromEnv(env: Record<string, string | undefined> = process.env): GasDropStore | null {
  const url = (env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '').trim()
  const token = (env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '').trim()
  if (!/^https:\/\//.test(url) || !token) return null
  return new UpstashStore(url, token)
}
