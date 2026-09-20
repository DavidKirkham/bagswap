import { Token } from '@uniswap/sdk-core'
import { PULSECHAIN_ID, WPLS_ADDRESS } from './chain'
import { PulseNative } from '@/lib/currency'

export const PLS = new PulseNative()

export const WPLS = new Token(PULSECHAIN_ID, WPLS_ADDRESS, 18, 'WPLS', 'Wrapped Pulse')
export const PLSX = new Token(PULSECHAIN_ID, '0x95B303987A60C71504D99Aa1b13B4DA07b0790ab', 18, 'PLSX', 'PulseX')
export const INC = new Token(PULSECHAIN_ID, '0x2fa878Ab3F87CC1C9737Fc071108F904c0B0C95d', 18, 'INC', 'Incentive')
export const HEX = new Token(PULSECHAIN_ID, '0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39', 8, 'HEX', 'HEX')
export const EHEX = new Token(PULSECHAIN_ID, '0x57fde0a71132198BBeC939B98976993d8D89D225', 8, 'eHEX', 'HEX from Ethereum')
export const DAI = new Token(PULSECHAIN_ID, '0xefD766cCb38EaF1dfd701853BFCe31359239F305', 18, 'DAI', 'Dai from Ethereum')
export const USDC = new Token(PULSECHAIN_ID, '0x15D38573d2feeb82e7ad5187aB8c1D52810B1f07', 6, 'USDC', 'USD Coin from Ethereum')
export const USDT = new Token(PULSECHAIN_ID, '0x0Cb6F5a34ad42ec934882A05265A7d5F59b51A2f', 6, 'USDT', 'Tether USD from Ethereum')
export const WETH = new Token(PULSECHAIN_ID, '0x02DcdD04e3F455D838cd1249292C58f3B79e3C3C', 18, 'WETH', 'Wrapped Ether from Ethereum')
export const WBTC = new Token(PULSECHAIN_ID, '0xb17D901469B9208B17d916112988A3FeD19b5cA1', 8, 'WBTC', 'Wrapped Bitcoin from Ethereum')

export const PITEAS_LOGO = (address: string) =>
  `https://raw.githubusercontent.com/piteasio/app-tokens/main/token-logo/${address}.png`

export type ListedToken = {
  chainId: number
  address: string
  symbol: string
  name: string
  decimals: number
  logoURI?: string
  isNative?: boolean
}

export const NATIVE_LISTED: ListedToken = {
  chainId: PULSECHAIN_ID,
  address: 'PLS',
  symbol: 'PLS',
  name: 'Pulse',
  decimals: 18,
  isNative: true,
  logoURI: './pls.svg'
}

export const CURATED_TOKENS: ListedToken[] = [
  NATIVE_LISTED,
  { chainId: PULSECHAIN_ID, address: WPLS.address, symbol: 'WPLS', name: 'Wrapped Pulse', decimals: 18, logoURI: PITEAS_LOGO(WPLS.address) },
  { chainId: PULSECHAIN_ID, address: PLSX.address, symbol: 'PLSX', name: 'PulseX', decimals: 18, logoURI: PITEAS_LOGO(PLSX.address) },
  { chainId: PULSECHAIN_ID, address: INC.address, symbol: 'INC', name: 'Incentive', decimals: 18, logoURI: PITEAS_LOGO(INC.address) },
  { chainId: PULSECHAIN_ID, address: HEX.address, symbol: 'HEX', name: 'HEX', decimals: 8, logoURI: PITEAS_LOGO(HEX.address) },
  { chainId: PULSECHAIN_ID, address: EHEX.address, symbol: 'eHEX', name: 'HEX from Ethereum', decimals: 8, logoURI: PITEAS_LOGO(EHEX.address) },
  { chainId: PULSECHAIN_ID, address: DAI.address, symbol: 'DAI', name: 'Dai from Ethereum', decimals: 18, logoURI: PITEAS_LOGO(DAI.address) },
  { chainId: PULSECHAIN_ID, address: USDC.address, symbol: 'USDC', name: 'USD Coin from Ethereum', decimals: 6, logoURI: PITEAS_LOGO(USDC.address) },
  { chainId: PULSECHAIN_ID, address: USDT.address, symbol: 'USDT', name: 'Tether USD from Ethereum', decimals: 6, logoURI: PITEAS_LOGO(USDT.address) },
  { chainId: PULSECHAIN_ID, address: WETH.address, symbol: 'WETH', name: 'Wrapped Ether from Ethereum', decimals: 18, logoURI: PITEAS_LOGO(WETH.address) },
  { chainId: PULSECHAIN_ID, address: WBTC.address, symbol: 'WBTC', name: 'Wrapped Bitcoin from Ethereum', decimals: 8, logoURI: PITEAS_LOGO(WBTC.address) }
]

/** Intermediaries used when searching PulseX V2 routes (Uniswap BASES_TO_CHECK_TRADES_AGAINST pattern). */
export const BASES_TO_CHECK_TRADES_AGAINST: Token[] = [WPLS, PLSX, HEX, INC, DAI, USDC]

export function listedToToken(item: ListedToken): Token | PulseNative {
  if (item.isNative) return PLS
  return new Token(PULSECHAIN_ID, item.address, item.decimals, item.symbol, item.name)
}

export function currencyKey(item: ListedToken): string {
  return item.isNative ? 'PLS' : item.address.toLowerCase()
}
