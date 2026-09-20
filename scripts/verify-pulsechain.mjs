/**
 * Live checks against public PulseChain RPCs. Run: npm run verify:pulsechain
 */
const RPCS = [
  process.env.VITE_PULSECHAIN_RPC,
  'https://rpc.pulsechain.com',
  'https://pulsechain-rpc.publicnode.com'
].filter(Boolean)

const V2_FACTORY = '0x29eA7545DEf87022BAdc76323F373EA1e707C523'
const V2_ROUTER = '0x165C3410fC91EF562C50559f7d2289fEbed552d9'
const WPLS = '0xA1077a294dDE1B09bB078844df40758a5D0f9a27'
const PLSX = '0x95B303987A60C71504D99Aa1b13B4DA07b0790ab'
const EXPECTED_INIT = '0x5dff1ac2d132f5ac2841294c6e9fc0ebafae8d447fac7996ef21c21112f411f1'
const EXPECTED_PAIR = '0x149b2c629e652f2e89e11cd57e5d4d77ee166f9f'

async function rpc(url, method, params) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  })
  const json = await res.json()
  if (json.error) throw new Error(`${url} ${method}: ${json.error.message}`)
  return json.result
}

function addressFromWord(word) {
  return `0x${word.slice(-40)}`
}

const rpcUrl = RPCS[0]
const chainId = await rpc(rpcUrl, 'eth_chainId', [])
if (Number(chainId) !== 369) throw new Error(`Expected chain 369, got ${chainId}`)

const factoryOnRouter = await rpc(rpcUrl, 'eth_call', [{ to: V2_ROUTER, data: '0xc45a0155' }, 'latest'])
if (addressFromWord(factoryOnRouter).toLowerCase() !== V2_FACTORY.toLowerCase()) {
  throw new Error(`Router.factory mismatch: ${factoryOnRouter}`)
}

const initHash = await rpc(rpcUrl, 'eth_call', [{ to: V2_FACTORY, data: '0x5855a25a' }, 'latest'])
if (initHash !== EXPECTED_INIT) throw new Error(`Unexpected INIT_CODE_PAIR_HASH ${initHash}`)

const wordA = WPLS.slice(2).toLowerCase().padStart(64, '0')
const wordB = PLSX.slice(2).toLowerCase().padStart(64, '0')
const pair = await rpc(rpcUrl, 'eth_call', [{ to: V2_FACTORY, data: `0xe6a43905${wordA}${wordB}` }, 'latest'])
if (addressFromWord(pair).toLowerCase() !== EXPECTED_PAIR.toLowerCase()) {
  throw new Error(`WPLS/PLSX pair mismatch: ${pair}`)
}

console.log('PulseChain 369 RPC OK:', rpcUrl)
console.log('PulseX V2 router', V2_ROUTER)
console.log('PulseX V2 factory', V2_FACTORY)
console.log('INIT_CODE_PAIR_HASH', initHash)
console.log('WPLS/PLSX pair', EXPECTED_PAIR)
