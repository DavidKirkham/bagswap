import { Currency } from '@uniswap/sdk-core'
import { useAccount, useBalance, useReadContract } from 'wagmi'
import { ERC20_ABI } from '@/config/abis'
import { PULSECHAIN_ID } from '@/config/chain'

export function useCurrencyBalance(currency?: Currency) {
  const { address } = useAccount()
  const native = useBalance({
    address,
    chainId: PULSECHAIN_ID,
    query: { enabled: Boolean(address && currency?.isNative) }
  })
  const token = useReadContract({
    address: currency && !currency.isNative ? (currency.wrapped.address as `0x${string}`) : undefined,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: PULSECHAIN_ID,
    query: { enabled: Boolean(address && currency && !currency.isNative) }
  })

  if (!currency) return { value: 0n, formatted: '0', refetch: () => undefined }
  if (currency.isNative) {
    return {
      value: native.data?.value ?? 0n,
      formatted: native.data?.formatted ?? '0',
      refetch: native.refetch
    }
  }
  return {
    value: token.data ?? 0n,
    formatted: token.data != null ? formatUnitsLoose(token.data, currency.decimals) : '0',
    refetch: token.refetch
  }
}

function formatUnitsLoose(value: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals)
  const whole = value / base
  const frac = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : whole.toString()
}
