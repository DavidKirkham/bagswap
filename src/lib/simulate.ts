import type { Abi, PublicClient } from 'viem'

const WRAPPER =
  /^(?:an unknown error occurred.*|an error occurred\.?|rpc request failed\.?|http request failed\.?|simulation failed|execution reverted\.?|the contract function ".+" reverted\.?)$/i

/** Prefer a decoded revert or the underlying message over viem's generic wrapper. */
export function revertReason(err: unknown): string {
  const candidates = collectMessages(err)
  if (candidates.length === 0) return 'Simulation failed'
  const ranked = candidates
    .map((text) => ({ text: normalizeReason(text), score: scoreReason(text) }))
    .filter((item) => item.text.length > 0)
    .sort((a, b) => b.score - a.score)
  return ranked[0]?.text || 'Simulation failed'
}

function collectMessages(err: unknown, depth = 0, out: string[] = []): string[] {
  if (!err || depth > 8) return out
  if (typeof err === 'string') {
    out.push(err)
    return out
  }
  if (typeof err !== 'object') return out
  const record = err as {
    reason?: unknown
    details?: unknown
    shortMessage?: unknown
    message?: unknown
    cause?: unknown
  }
  for (const value of [record.reason, record.details, record.shortMessage, record.message]) {
    if (typeof value === 'string' && value.trim()) out.push(value)
  }
  if (record.cause && record.cause !== err) collectMessages(record.cause, depth + 1, out)
  return out
}

function normalizeReason(text: string): string {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter(
      (line) =>
        !/^contract call:/i.test(line) &&
        !/^raw call arguments:/i.test(line) &&
        !/^details:/i.test(line) &&
        !/^docs:/i.test(line) &&
        !/^version:/i.test(line) &&
        !/^url:/i.test(line) &&
        !/^request body:/i.test(line) &&
        !/^address:/i.test(line) &&
        !/^function:/i.test(line) &&
        !/^args:/i.test(line) &&
        !/^sender:/i.test(line) &&
        !/^from:/i.test(line) &&
        !/^to:/i.test(line)
    )
  const specific = lines.find((line) => scoreReason(line) >= 6)
  const picked = specific ?? lines.find((line) => !/^the contract function /i.test(line)) ?? lines[0] ?? text
  return picked.replace(/^execution reverted:?\s*/i, '').replace(/\.$/, '').trim()
}

function scoreReason(text: string): number {
  const line = text.trim()
  if (!line) return 0
  if (WRAPPER.test(line)) return 1
  if (/^the contract function ".+" reverted with/i.test(line)) return 5
  if (/pulseXrouter:|transferhelper|insufficient_|identical_addresses|expired|insufficient funds|transfer.*fail/i.test(line))
    return 8
  if (/^execution reverted\b/i.test(line)) return 3
  return 4
}

export async function simulateWrite(
  client: PublicClient,
  params: {
    account: `0x${string}`
    address: `0x${string}`
    abi: Abi
    functionName: string
    args?: readonly unknown[]
    value?: bigint
  }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    await client.simulateContract({
      account: params.account,
      address: params.address,
      abi: params.abi,
      functionName: params.functionName,
      args: params.args as never,
      value: params.value
    } as never)
    return { ok: true }
  } catch (err) {
    return { ok: false, reason: revertReason(err) }
  }
}
