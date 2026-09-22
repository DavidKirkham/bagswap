/**
 * Merge LI.FI / viem metadata into src/config/networks.json.
 * Never invents AMM routers. PulseChain 369 stays PulseX V2 + Switch.
 *
 * Usage: node scripts/enrich-networks.mjs
 */
import { writeFileSync, readFileSync } from 'node:fs'
import { getAddress } from 'viem'
import * as viemChains from 'viem/chains'

const registryPath = new URL('../src/config/networks.json', import.meta.url)
const chainsMdPath = new URL('../CHAINS.md', import.meta.url)

const OP_STACK_WETH = '0x4200000000000000000000000000000000000006'
const WRAPPED = {
  1: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  10: OP_STACK_WETH,
  14: '0x1D80c49BbBCd1C0911346656B529DF9E5c2F783d',
  25: '0x5C7F8A570d578ED84E63fdFA7b1eE72dEae1CE23',
  56: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
  100: '0xe91D153E0b41518A2Ce8Dd3D7944Fa863463a97d',
  130: OP_STACK_WETH,
  137: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270',
  146: '0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38',
  169: '0x0Dc808adcE2099A9F62AA97D9862095e1dA0C8f8',
  204: '0x4200000000000000000000000000000000000006',
  250: '0x21be370D5312f44cB42ce377BC9b8a0cEF1A4C83',
  252: '0xFc00000000000000000000000000000000000001',
  288: '0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000',
  324: '0x5AEa5775959fBC2557Cc8789bC1bf90A79EB83D9',
  369: '0xA1077a294dDE1B09bB078844df40758a5D0f9a27',
  480: OP_STACK_WETH,
  1088: '0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000',
  1101: '0x4F9A0e7FD2Bf6067db6994CF12E4495Df938E6e9',
  1284: '0xAcc15dC74880C9944775448304B263D191c6077F',
  1285: '0x98878B06941bE7228FF327F3eDE41A8AC63C8f0B',
  1329: '0xE30feDd158A2e3b13e9badaeABaFc5516e95e8C7',
  1868: OP_STACK_WETH,
  5000: '0x78c1b0C915c4FAA5FffA6CAbf0219DA63d7f4cB8',
  8453: OP_STACK_WETH,
  34443: OP_STACK_WETH,
  42161: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
  42170: '0x722E8BdD2ce80A4422E880164f2079488e115365',
  42220: '0x471EcE3750Da237f93B8E339c536989b8978a438',
  43114: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7',
  57073: OP_STACK_WETH,
  59144: '0xe5D7C2a44FfDDf6b295A15c148167daaAf5Cf34f',
  81457: '0x4300000000000000000000000000000000000004',
  534352: OP_STACK_WETH,
  7777777: OP_STACK_WETH,
  80094: '0x6969696969696969696969696969696969696969',
  1666600000: '0xcF664087a5bB0237a0BAd6742852ec6c8d69A27a'
}

const QUOTE = {
  1: { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  10: { address: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  25: { address: '0xc21223249CA28397B4B6541dfFaEcC539BfF0c59', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  56: { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT', name: 'Tether USD', decimals: 18 },
  100: { address: '0xDDAfbb505ad214D7b80b1f830fcCc89B60fb7A83', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  130: { address: '0x078D782b760474a361dDA0AF3839290b0EF57AD6', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  137: { address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  146: { address: '0x29219dd400f2Bf60E5a23d13Be72B486D4038894', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  204: { address: '0x9e5AAC1Ba1a2e6aEd6b32689DFcF62A509Ca96f3', symbol: 'USDT', name: 'Tether USD', decimals: 18 },
  250: { address: '0x04068DA6C83FCFD5CdeE785B2F1655597DF4Ca8B', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  324: { address: '0x1d17CBcF0D6D143135aE902365D2E5e2A16538D4', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  369: { address: '0x95B303987A60C71504D99Aa1b13B4DA07b0790ab', symbol: 'PLSX', name: 'PulseX', decimals: 18 },
  480: { address: '0x79A02482A880bCE3F13e09Da970dC34db4CD24d1', symbol: 'USDC.e', name: 'Bridged USDC', decimals: 6 },
  1088: { address: '0xEA32A96608495e54156Ae48931A7c20f0dcc1a21', symbol: 'm.USDC', name: 'USDC', decimals: 6 },
  1101: { address: '0xA8CE8aee82c5704230C5E9d8E2A1C839A748cafc', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  5000: { address: '0x09Bc4E0D864854c6aFB6eB9A9cdF58aC190D0dF9', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  8453: { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  34443: { address: '0xd988097fb8612cc24eeC14542bC03424c4590Ef9', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  42161: { address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  42220: { address: '0x765DE816845861e75A25fCA122bb6898B8B1282a', symbol: 'cUSD', name: 'Celo Dollar', decimals: 18 },
  43114: { address: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a3E', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  59144: { address: '0x176211869cA2b568f2A7D4EE941E073a821EE1ff', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  80094: { address: '0x549943e04f40284185054145c6E4e9568C1D3241', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  81457: { address: '0x4300000000000000000000000000000000000003', symbol: 'USDB', name: 'USDB', decimals: 18 },
  534352: { address: '0x06eFdBFf2a14a7c8E15932D1C534A79974ceC3E7', symbol: 'USDC', name: 'USD Coin', decimals: 6 }
}

const DEXSCREENER = {
  1: 'ethereum',
  10: 'optimism',
  25: 'cronos',
  56: 'bsc',
  100: 'gnosis',
  122: 'fuse',
  130: 'unichain',
  137: 'polygon',
  146: 'sonic',
  169: 'manta',
  196: 'xlayer',
  204: 'opbnb',
  250: 'fantom',
  252: 'fraxtal',
  288: 'boba',
  324: 'zksync',
  369: 'pulsechain',
  480: 'worldchain',
  1088: 'metis',
  1101: 'polygonzkevm',
  1284: 'moonbeam',
  1285: 'moonriver',
  1329: 'sei',
  1868: 'soneium',
  2222: 'kava',
  5000: 'mantle',
  8453: 'base',
  34443: 'mode',
  42161: 'arbitrum',
  42170: 'arbitrumnova',
  42220: 'celo',
  43114: 'avalanche',
  57073: 'ink',
  59144: 'linea',
  80094: 'berachain',
  81457: 'blast',
  534352: 'scroll',
  7777777: 'zora'
}

const TOKEN_LISTS = {
  1: 'https://tokens.coingecko.com/ethereum/all.json',
  10: 'https://tokens.coingecko.com/optimistic-ethereum/all.json',
  56: 'https://tokens.pancakeswap.finance/pancakeswap-extended.json',
  100: 'https://tokens.coingecko.com/xdai/all.json',
  137: 'https://tokens.coingecko.com/polygon-pos/all.json',
  8453: 'https://tokens.coingecko.com/base/all.json',
  42161: 'https://tokens.coingecko.com/arbitrum-one/all.json',
  43114: 'https://tokens.coingecko.com/avalanche/all.json',
  42220: 'https://tokens.coingecko.com/celo/all.json',
  369: 'https://raw.githubusercontent.com/piteasio/app-tokens/main/piteas-tokenlist.json'
}

function checksum(addr) {
  if (!addr) return null
  try {
    return getAddress(addr)
  } catch {
    return null
  }
}

const viemById = new Map()
for (const chain of Object.values(viemChains)) {
  if (chain && typeof chain === 'object' && 'id' in chain) {
    if (!viemById.has(chain.id)) viemById.set(chain.id, chain)
  }
}

const res = await fetch('https://li.quest/v1/chains')
if (!res.ok) throw new Error(`LI.FI chains ${res.status}`)
const lifiJson = await res.json()
const lifiById = new Map((lifiJson.chains || []).filter((c) => c.mainnet !== false && !/testnet/i.test(c.name || '')).map((c) => [c.id, c]))

const networks = JSON.parse(readFileSync(registryPath, 'utf8'))

for (const net of networks) {
  const lifi = lifiById.get(net.id)
  const viem = viemById.get(net.id)

  if (net.id === 369) {
    net.swapBackend = 'pulsex-v2'
    net.limitOrders = 'switch'
    net.tokenListUrl = TOKEN_LISTS[369]
    net.wrappedNative = checksum(WRAPPED[369])
    net.quoteToken = { ...QUOTE[369], address: checksum(QUOTE[369].address) }
    net.dexScreenerSlug = DEXSCREENER[369]
    continue
  }
  if (lifi) {
    net.swapBackend = 'lifi'
    net.limitOrders = net.limitOrders || 'none'
  } else {
    net.swapBackend = 'none'
    net.limitOrders = 'none'
  }

  if (TOKEN_LISTS[net.id]) net.tokenListUrl = TOKEN_LISTS[net.id]

  if (lifi?.metamask?.rpcUrls?.length) {
    const merged = [...(net.rpcUrls || []), ...lifi.metamask.rpcUrls].filter(Boolean)
    net.rpcUrls = [...new Set(merged)].slice(0, 4)
  }
  if (viem?.rpcUrls?.default?.http?.length) {
    const merged = [...(net.rpcUrls || []), ...viem.rpcUrls.default.http].filter(Boolean)
    net.rpcUrls = [...new Set(merged)].slice(0, 4)
  }

  if (!net.wrappedNative && WRAPPED[net.id]) net.wrappedNative = WRAPPED[net.id]
  if (!net.wrappedNative && viem?.contracts?.l2StandardBridge) net.wrappedNative = OP_STACK_WETH
  if (net.wrappedNative) net.wrappedNative = checksum(net.wrappedNative)

  if (QUOTE[net.id]) {
    net.quoteToken = { ...QUOTE[net.id], address: checksum(QUOTE[net.id].address) }
  }
  if (DEXSCREENER[net.id]) net.dexScreenerSlug = DEXSCREENER[net.id]
  else if (net.dexScreenerSlug === undefined) net.dexScreenerSlug = null
  if (!net.tokenListUrl) net.tokenListUrl = null
}

writeFileSync(registryPath, `${JSON.stringify(networks, null, 2)}\n`)

const counts = {
  total: networks.length,
  lifi: networks.filter((n) => n.swapBackend === 'lifi').length,
  pulsex: networks.filter((n) => n.swapBackend === 'pulsex-v2').length,
  none: networks.filter((n) => n.swapBackend === 'none').length,
  limits: networks.filter((n) => n.limitOrders === 'switch').length,
  wrapped: networks.filter((n) => n.wrappedNative).length,
  lists: networks.filter((n) => n.tokenListUrl).length
}

const lines = [
  '# BagSwap supported chains',
  '',
  `Generated from \`src/config/networks.json\` (${counts.total} EVM networks).`,
  '',
  `- PulseX V2 (verified router): **${counts.pulsex}** (PulseChain 369)`,
  `- LI.FI aggregator swaps: **${counts.lifi}**`,
  `- Network switch / add-to-wallet only: **${counts.none}**`,
  `- Limit orders: **${counts.limits}** (Switch on PulseChain)`,
  `- Wrapped-native known: ${counts.wrapped} · token list URL: ${counts.lists}`,
  '',
  'Non-EVM (Solana, Bitcoin) is not included. Do not invent router addresses for the network-only set.',
  '',
  '| Chain id | Name | Backend | Limits | Native |',
  '| --- | --- | --- | --- | --- |'
]
for (const net of [...networks].sort((a, b) => a.name.localeCompare(b.name))) {
  lines.push(`| ${net.id} | ${net.name} | ${net.swapBackend} | ${net.limitOrders} | ${net.nativeSymbol} |`)
}
writeFileSync(chainsMdPath, `${lines.join('\n')}\n`)

console.log(counts)
