/**
 * Probe documented PulseChain V2-compatible routers.
 * Factory must come from router.factory(); pairs must exist on-chain.
 */
const RPC = process.env.VITE_PULSECHAIN_RPC || 'https://rpc.pulsechain.com'
const WPLS = '0xA1077a294dDE1B09bB078844df40758a5D0f9a27'
const PLSX = '0x95B303987A60C71504D99Aa1b13B4DA07b0790ab'
const HEX = '0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39'

const ROUTERS = [
  { name: 'PulseX V2', router: '0x165C3410fC91EF562C50559f7d2289fEbed552d9' },
  { name: 'PulseX V1', router: '0x98bf93ebf5c380C0e6Ae8e192A7e2AE08edAcc02' },
  { name: '9inch V2', router: '0xeB45a3c4aedd0F47F345fB4c8A1802BB5740d725' },
  { name: 'SparkSwap V2', router: '0x76C08825b4A675FD6a17A244660BabeB4ADA79d5' }
]

async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  })
  const json = await res.json()
  if (json.error) throw new Error(json.error.message)
  return json.result
}

function addr(word) {
  if (!word || word === '0x') return null
  return `0x${word.slice(-40)}`
}

function pad(address) {
  return address.slice(2).toLowerCase().padStart(64, '0')
}

async function call(to, data) {
  return rpc('eth_call', [{ to, data }, 'latest'])
}

let failed = false
for (const item of ROUTERS) {
  try {
    const factory = addr(await call(item.router, '0xc45a0155'))
    if (!factory || factory === '0x0000000000000000000000000000000000000000') {
      throw new Error('router.factory() empty')
    }
    const pairs = BigInt(await call(factory, '0x574f2ba3'))
    if (pairs === 0n) throw new Error('factory has no pairs')
    let init = 'n/a'
    try {
      init = await call(factory, '0x5855a25a')
    } catch {
      init = 'n/a'
    }
    const wplsPlsx = addr(await call(factory, `0xe6a43905${pad(WPLS)}${pad(PLSX)}`))
    const wplsHex = addr(await call(factory, `0xe6a43905${pad(WPLS)}${pad(HEX)}`))
    console.log(JSON.stringify({
      name: item.name,
      router: item.router,
      factory,
      allPairsLength: pairs.toString(),
      initCodeHash: init,
      wplsPlsx,
      wplsHex
    }))
  } catch (err) {
    failed = true
    console.error(JSON.stringify({ name: item.name, error: String(err) }))
  }
}
if (failed) process.exit(1)
