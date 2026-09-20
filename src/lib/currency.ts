import { Currency, NativeCurrency, Token } from '@uniswap/sdk-core'
import { PULSECHAIN_ID, WPLS_ADDRESS } from '@/config/chain'

const WPLS = new Token(PULSECHAIN_ID, WPLS_ADDRESS, 18, 'WPLS', 'Wrapped Pulse')

export class PulseNative extends NativeCurrency {
  public constructor() {
    super(PULSECHAIN_ID, 18, 'PLS', 'Pulse')
  }

  public get wrapped(): Token {
    return WPLS
  }

  public equals(other: Currency): boolean {
    return other.isNative && other.chainId === this.chainId
  }
}

export function isWrapPair(input?: Currency, output?: Currency): boolean {
  if (!input || !output) return false
  const wrapNative = input.isNative && output.equals(input.wrapped)
  const unwrapNative = output.isNative && input.equals(output.wrapped)
  return wrapNative || unwrapNative
}

export function wrappedCurrency(currency: Currency): Token {
  return currency.isNative ? currency.wrapped : (currency as Token)
}

export function currencySymbol(currency: Currency): string {
  return currency.symbol ?? (currency.isNative ? 'PLS' : 'TOKEN')
}

export function explorerTokenUrl(address: string): string {
  return `https://scan.pulsechain.com/token/${address}`
}

export function explorerTxUrl(hash: string): string {
  return `https://scan.pulsechain.com/tx/${hash}`
}

export function explorerAddressUrl(address: string): string {
  return `https://scan.pulsechain.com/address/${address}`
}

export function shortenAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}
