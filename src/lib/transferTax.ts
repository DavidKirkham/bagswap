/**
 * Fee-on-transfer / tax token detection (audit M4).
 *
 * BagSwapFeeRouter and venue swaps use non-Supporting* UniswapV2 methods.
 * We fail closed when a token looks taxed, rather than silently under-delivering.
 */
import { encodeFunctionData, type Hex, type PublicClient } from 'viem'
import type { ListedToken } from '@/config/tokens'

export const FOT_ERROR =
  'This token appears to charge a transfer/tax fee. BagSwap does not support fee-on-transfer tokens (swaps would revert or under-deliver).'

const FEE_VIEWS: { sig: string; name: string }[] = [
  { name: 'sellFee', sig: '0x75f380a2' }, // sellFee() — varies by compiler; we use full ABI encode below
]

/** Common tax-token view getters (uint256 bips or percent). */
const UINT_FEE_ABI = [
  { type: 'function', name: 'sellFee', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'buyFee', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'taxFee', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'liquidityFee', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'totalFees', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'transferTax', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'feePercent', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: '_sellFee', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: '_buyFee', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
] as const

function readUint(data: Hex | undefined): bigint | null {
  if (!data || data === '0x' || data.length < 66) return null
  try {
    return BigInt(data)
  } catch {
    return null
  }
}

/**
 * Probe well-known tax fee getters. Also compare a simulated self-transfer amount
 * when the wallet holds a sample balance (via eth_call + eth_getStorage is not portable,
 * so we use getters + optional transfer revert heuristics in the swap error mapper).
 */
export async function assertNoTransferTax(args: {
  client: PublicClient
  account: `0x${string}`
  token: ListedToken
}): Promise<void> {
  if (args.token.isNative) return
  const token = args.token.address as `0x${string}`

  for (const item of UINT_FEE_ABI) {
    try {
      const data = encodeFunctionData({ abi: [item], functionName: item.name, args: [] })
      const result = await args.client.call({ to: token, data })
      const value = readUint(result.data)
      // Treat any positive fee (even 1 bip / 1%) as unsupported. Cap absurd values that are not fees.
      if (value != null && value > 0n && value <= 10_000n) {
        throw new Error(FOT_ERROR)
      }
      // Some tokens use 1000 = 10% scale
      if (value != null && value > 10_000n && value <= 1_000_000n) {
        throw new Error(FOT_ERROR)
      }
    } catch (err) {
      if (err instanceof Error && err.message === FOT_ERROR) throw err
    }
  }

  void FEE_VIEWS
}

/** Map generic swap simulation failures to a FoT hint when the revert smells like a tax token. */
export function transferTaxHintFromRevert(reason: string): string | null {
  const lower = reason.toLowerCase()
  if (
    lower.includes('transferhelper') ||
    lower.includes('transfer_from_failed') ||
    lower.includes('transferamountexceeds') ||
    lower.includes('fee') && lower.includes('transfer')
  ) {
    return FOT_ERROR
  }
  return null
}
