import { NativeCurrency, Token, type Currency } from '@uniswap/sdk-core'
import { PULSECHAIN_ID, WPLS_ADDRESS } from './chain'
import type { BagNetwork } from './networks'
import { getNetwork } from './networks'

export const ETHEREUM_ID = 1 as const

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'
const NATIVE_SENTINEL = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'

export const PLS = /* PulseChain native kept for V2 SDK */ new (class PulseNative extends NativeCurrency {
  public constructor() {
    super(PULSECHAIN_ID, 18, 'PLS', 'Pulse')
  }
  public get wrapped(): Token {
    return new Token(PULSECHAIN_ID, WPLS_ADDRESS, 18, 'WPLS', 'Wrapped Pulse')
  }
  public equals(other: Currency): boolean {
    return other.isNative && other.chainId === this.chainId
  }
})()

export class BagNative extends NativeCurrency {
  private readonly wrappedToken: Token
  constructor(network: BagNetwork) {
    super(network.id, network.nativeDecimals, network.nativeSymbol, network.nativeName)
    const wrapped =
      network.wrappedNative && network.wrappedNative.toLowerCase() !== ZERO_ADDRESS
        ? network.wrappedNative
        : NATIVE_SENTINEL
    this.wrappedToken = new Token(
      network.id,
      wrapped as `0x${string}`,
      18,
      `W${network.nativeSymbol}`,
      `Wrapped ${network.nativeName}`
    )
  }
  public get wrapped(): Token {
    return this.wrappedToken
  }
  public equals(other: Currency): boolean {
    return other.isNative && other.chainId === this.chainId
  }
}

export type ListedToken = {
  chainId: number
  address: string
  symbol: string
  name: string
  decimals: number
  logoURI?: string
  isNative?: boolean
  source?: 'curated' | 'list' | 'aggregator' | 'imported'
}

export const NATIVE_LISTED: ListedToken = {
  chainId: PULSECHAIN_ID,
  address: 'PLS',
  symbol: 'PLS',
  name: 'Pulse',
  decimals: 18,
  isNative: true,
  logoURI: './pls.svg',
  source: 'curated'
}

export const PITEAS_LOGO = (address: string) =>
  `https://raw.githubusercontent.com/piteasio/app-tokens/main/token-logo/${address}.png`

export const WPLS = new Token(PULSECHAIN_ID, WPLS_ADDRESS, 18, 'WPLS', 'Wrapped Pulse')
export const PLSX = new Token(PULSECHAIN_ID, '0x95B303987A60C71504D99Aa1b13B4DA07b0790ab', 18, 'PLSX', 'PulseX')
export const INC = new Token(PULSECHAIN_ID, '0x2fa878Ab3F87CC1C9737Fc071108F904c0B0C95d', 18, 'INC', 'Incentive')
export const HEX = new Token(PULSECHAIN_ID, '0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39', 8, 'HEX', 'HEX')
export const EHEX = new Token(PULSECHAIN_ID, '0x57fde0a71132198BBeC939B98976993d8D89D225', 8, 'eHEX', 'HEX from Ethereum')
/**
 * Canonical HEX on Ethereum. PulseChain-facing UIs call this eHEX so it is
 * distinct from PulseChain HEX (same address on chain 369, different asset).
 * On-chain symbol is HEX; decimals are 8.
 */
export const ETHEREUM_HEX_ADDRESS = '0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39' as const
export const ETHEREUM_EHEX: ListedToken = {
  chainId: ETHEREUM_ID,
  address: ETHEREUM_HEX_ADDRESS,
  symbol: 'eHEX',
  name: 'HEX',
  decimals: 8,
  logoURI:
    'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39/logo.png',
  source: 'curated'
}
export const DAI = new Token(PULSECHAIN_ID, '0xefD766cCb38EaF1dfd701853BFCe31359239F305', 18, 'DAI', 'Dai from Ethereum')
export const USDC = new Token(PULSECHAIN_ID, '0x15D38573d2feeb82e7ad5187aB8c1D52810B1f07', 6, 'USDC', 'USD Coin from Ethereum')
export const USDT = new Token(PULSECHAIN_ID, '0x0Cb6F5a34ad42ec934882A05265A7d5F59b51A2f', 6, 'USDT', 'Tether USD from Ethereum')
export const WETH = new Token(PULSECHAIN_ID, '0x02DcdD04e3F455D838cd1249292C58f3B79e3C3C', 18, 'WETH', 'Wrapped Ether from Ethereum')
export const WBTC = new Token(PULSECHAIN_ID, '0xb17D901469B9208B17d916112988A3FeD19b5cA1', 8, 'WBTC', 'Wrapped Bitcoin from Ethereum')
/**
 * Product YBAC on PulseChain (chainId 369).
 * ERC-20 0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4 — decimals()=18, symbol()=YBAC, name()=Youll Buy Any Coin.
 * PulseX V2 WPLS/YBAC pair 0x0eD8A8565e89f0bf6ecec19d6a8b333a29a80374 (factory 0x29eA7545DEf87022BAdc76323F373EA1e707C523).
 * Verified 2026-09-22. Address is EIP-55; the same account as 0x78706Ccf8c2F47e18d28964dE3686e4FE31de2c4.
 */
export const YBAC_ADDRESS = '0x78706cCf8C2f47E18D28964DE3686e4FE31de2C4' as const
export const YBAC_PULSEX_V2_PAIR = '0x0eD8A8565e89f0bf6ecec19d6a8b333a29a80374' as const
export const YBAC = new Token(PULSECHAIN_ID, YBAC_ADDRESS, 18, 'YBAC', 'Youll Buy Any Coin')

export const CURATED_TOKENS: ListedToken[] = [
  NATIVE_LISTED,
  { chainId: PULSECHAIN_ID, address: WPLS.address, symbol: 'WPLS', name: 'Wrapped Pulse', decimals: 18, logoURI: PITEAS_LOGO(WPLS.address), source: 'curated' },
  { chainId: PULSECHAIN_ID, address: PLSX.address, symbol: 'PLSX', name: 'PulseX', decimals: 18, logoURI: PITEAS_LOGO(PLSX.address), source: 'curated' },
  { chainId: PULSECHAIN_ID, address: INC.address, symbol: 'INC', name: 'Incentive', decimals: 18, logoURI: PITEAS_LOGO(INC.address), source: 'curated' },
  { chainId: PULSECHAIN_ID, address: HEX.address, symbol: 'HEX', name: 'HEX', decimals: 8, logoURI: PITEAS_LOGO(HEX.address), source: 'curated' },
  { chainId: PULSECHAIN_ID, address: EHEX.address, symbol: 'eHEX', name: 'HEX from Ethereum', decimals: 8, logoURI: PITEAS_LOGO(EHEX.address), source: 'curated' },
  { chainId: PULSECHAIN_ID, address: DAI.address, symbol: 'DAI', name: 'Dai from Ethereum', decimals: 18, logoURI: PITEAS_LOGO(DAI.address), source: 'curated' },
  { chainId: PULSECHAIN_ID, address: USDC.address, symbol: 'USDC', name: 'USD Coin from Ethereum', decimals: 6, logoURI: PITEAS_LOGO(USDC.address), source: 'curated' },
  { chainId: PULSECHAIN_ID, address: USDT.address, symbol: 'USDT', name: 'Tether USD from Ethereum', decimals: 6, logoURI: PITEAS_LOGO(USDT.address), source: 'curated' },
  { chainId: PULSECHAIN_ID, address: WETH.address, symbol: 'WETH', name: 'Wrapped Ether from Ethereum', decimals: 18, logoURI: PITEAS_LOGO(WETH.address), source: 'curated' },
  { chainId: PULSECHAIN_ID, address: WBTC.address, symbol: 'WBTC', name: 'Wrapped Bitcoin from Ethereum', decimals: 8, logoURI: PITEAS_LOGO(WBTC.address), source: 'curated' },
  {
    chainId: PULSECHAIN_ID,
    address: YBAC.address,
    symbol: 'YBAC',
    name: 'Youll Buy Any Coin',
    decimals: 18,
    logoURI: '/tokens/ybac.png',
    source: 'curated'
  }
]

/** Pinned picker tokens for Ethereum. Remote lists are sliced and often omit HEX. */
export const ETHEREUM_CURATED_TOKENS: ListedToken[] = [ETHEREUM_EHEX]

export const NINEINCH = new Token(PULSECHAIN_ID, '0x3ca80d83277e721171284667829c686527B8b3c5', 18, '9INCH', '9INCH')

export const BASES_TO_CHECK_TRADES_AGAINST: Token[] = [WPLS, PLSX, HEX, INC, DAI, USDC, NINEINCH]

export function nativeListed(network: BagNetwork): ListedToken {
  return {
    chainId: network.id,
    address: 'NATIVE',
    symbol: network.nativeSymbol,
    name: network.nativeName,
    decimals: network.nativeDecimals,
    isNative: true,
    source: 'curated'
  }
}

export function wrappedListed(network: BagNetwork): ListedToken | null {
  if (!network.wrappedNative) return null
  return {
    chainId: network.id,
    address: network.wrappedNative,
    symbol: network.id === PULSECHAIN_ID ? 'WPLS' : `W${network.nativeSymbol}`,
    name: `Wrapped ${network.nativeName}`,
    decimals: 18,
    source: 'curated'
  }
}

export function isNativeListed(item: ListedToken): boolean {
  if (item.isNative) return true
  const address = item.address.toLowerCase()
  return (
    address === 'native' ||
    address === 'pls' ||
    address === ZERO_ADDRESS ||
    address === NATIVE_SENTINEL.toLowerCase()
  )
}

export function listedToToken(item: ListedToken): Token | NativeCurrency {
  const network = getNetwork(item.chainId)
  if (isNativeListed(item)) {
    if (item.chainId === PULSECHAIN_ID) return PLS
    return new BagNative(network)
  }
  return new Token(item.chainId, item.address, Number(item.decimals), item.symbol, item.name)
}

export function currencyKey(item: ListedToken): string {
  return `${item.chainId}:${item.isNative ? 'NATIVE' : item.address.toLowerCase()}`
}

export function defaultPair(network: BagNetwork): { input: ListedToken; output: ListedToken } {
  const input = nativeListed(network)
  // Landing pair on PulseChain is native PLS → curated YBAC. Other chains stay native vs quote token.
  if (network.id === PULSECHAIN_ID) {
    const ybac = CURATED_TOKENS.find(
      (token) => token.chainId === PULSECHAIN_ID && token.address.toLowerCase() === YBAC.address.toLowerCase()
    )
    if (ybac) return { input, output: ybac }
  }
  if (network.quoteToken) {
    return {
      input,
      output: {
        chainId: network.id,
        address: network.quoteToken.address,
        symbol: network.quoteToken.symbol,
        name: network.quoteToken.name,
        decimals: network.quoteToken.decimals,
        source: 'list'
      }
    }
  }
  const wrapped = wrappedListed(network)
  return { input, output: wrapped ?? input }
}
