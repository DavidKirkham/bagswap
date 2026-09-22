import type { Abi, PublicClient } from 'viem'

export function revertReason(err: unknown): string {
  if (!err || typeof err !== 'object') return 'Simulation failed'
  const anyErr = err as {
    shortMessage?: string
    message?: string
    cause?: { shortMessage?: string; reason?: string; message?: string }
    details?: string
  }
  return (
    anyErr.shortMessage ||
    anyErr.cause?.shortMessage ||
    anyErr.cause?.reason ||
    anyErr.details ||
    anyErr.message ||
    'Simulation failed'
  )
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
