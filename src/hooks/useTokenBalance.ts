import { Currency } from '@uniswap/sdk-core'
import { useAccount, useBalance, useReadContract } from 'wagmi'
import { ERC20_ABI } from '@/config/abis'

export function useCurrencyBalance(currency?: Currency, chainId?: number) {
  const { address } = useAccount()
  const id = chainId ?? currency?.chainId
  const nativeEnabled = Boolean(address && currency?.isNative && id)
  const tokenEnabled = Boolean(address && currency && !currency.isNative && id)
  const native = useBalance({
    address,
    chainId: id,
    query: { enabled: nativeEnabled }
  })
  const token = useReadContract({
    address: currency && !currency.isNative ? (currency.wrapped.address as `0x${string}`) : undefined,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: id,
    query: { enabled: tokenEnabled }
  })

  if (!currency) return { value: 0n, formatted: '0', isLoading: false, isError: false, refetch: () => undefined }
  if (currency.isNative) {
    return {
      value: native.data?.value ?? 0n,
      formatted: native.data?.formatted ?? '0',
      isLoading: nativeEnabled && native.data == null && !native.isError,
      isError: nativeEnabled && native.isError,
      refetch: native.refetch
    }
  }
  return {
    value: token.data ?? 0n,
    formatted: token.data != null ? formatUnitsLoose(token.data, currency.decimals) : '0',
    isLoading: tokenEnabled && token.data == null && !token.isError,
    isError: tokenEnabled && token.isError,
    refetch: token.refetch
  }
}

function formatUnitsLoose(value: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals)
  const whole = value / base
  const frac = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : whole.toString()
}
