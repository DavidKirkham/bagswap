import { Currency } from '@uniswap/sdk-core'
import { useAccount, useBalance, useReadContract } from 'wagmi'
import { ERC20_ABI } from '@/config/abis'

export function useCurrencyBalance(currency?: Currency, chainId?: number) {
  const { address } = useAccount()
  const id = chainId ?? currency?.chainId
  const native = useBalance({
    address,
    chainId: id,
    query: { enabled: Boolean(address && currency?.isNative && id) }
  })
  const token = useReadContract({
    address: currency && !currency.isNative ? (currency.wrapped.address as `0x${string}`) : undefined,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: id,
    query: { enabled: Boolean(address && currency && !currency.isNative && id) }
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
