/**
 * Live eth_call checks for the official PulseChain bridge addresses in
 * src/config/bridge.ts. Read-only. Run: npm run verify:bridge
 */
import { createPublicClient, http, keccak256, parseAbi, parseEther, encodeFunctionData, toHex, zeroAddress } from 'viem'

const ETH_RPC = process.env.ETH_RPC || 'https://ethereum.publicnode.com'
const PLS_RPC = process.env.VITE_PULSECHAIN_RPC || 'https://rpc.pulsechain.com'
const eth = createPublicClient({ transport: http(ETH_RPC) })
const pls = createPublicClient({ transport: http(PLS_RPC) })

const B = {
  foreignMediator: '0x1715a3E4A142d8b698131108995174F37aEBA10D',
  homeMediator: '0x4fD0aaa7506f3d9cB8274bdB946Ec42A1b8751Ef',
  foreignAmb: '0xd0764FAe29E0a6a96fF685f71CfC685456D5636c',
  homeAmb: '0x6ef79FD6f9f840264332884240539Ed7A2dA8b2b',
  wethRouter: '0x8AC4ae65b3656e26dC4e0e69108B392283350f55'
}
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'
const ASSETS = [
  ['ETH (WETH)', WETH, '0x02DcdD04e3F455D838cd1249292C58f3B79e3C3C'],
  ['USDC', '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', '0x15D38573d2feeb82e7ad5187aB8c1D52810B1f07'],
  ['USDT', '0xdAC17F958D2ee523a2206206994597C13D831ec7', '0x0Cb6F5a34ad42ec934882A05265A7d5F59b51A2f'],
  ['DAI', '0x6B175474E89094C44Da98b954EedeAC495271d0F', '0xefD766cCb38EaF1dfd701853BFCe31359239F305'],
  ['HEX', '0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39', '0x57fde0a71132198BBeC939B98976993d8D89D225']
]
const FOREIGN_TO_HOME_FEE = '0x03be2b2875cb41e0e77355e802a16769bb8dfcf825061cde185c73bf94f12625'

const abi = parseAbi([
  'function getBridgeMode() pure returns (bytes4)',
  'function bridgeContract() view returns (address)',
  'function mediatorContractOnOtherSide() view returns (address)',
  'function getCurrentDay() view returns (uint256)',
  'function feeManager() view returns (address)',
  'function isRegisteredAsNativeToken(address) view returns (bool)',
  'function nativeTokenAddress(address) view returns (address)',
  'function bridgedTokenAddress(address) view returns (address)',
  'function minPerTx(address) view returns (uint256)',
  'function maxPerTx(address) view returns (uint256)',
  'function dailyLimit(address) view returns (uint256)',
  'function executionMaxPerTx(address) view returns (uint256)',
  'function executionDailyLimit(address) view returns (uint256)',
  'function requiredBlockConfirmations() view returns (uint256)',
  'function requiredSignatures() view returns (uint256)',
  'function FOREIGN_TO_HOME_FEE() view returns (bytes32)',
  'function calculateFee(bytes32,address,uint256) view returns (uint256)',
  'function WETH() view returns (address)',
  'function bridge() view returns (address)',
  'function wrapAndRelayTokens(address) payable'
])
const read = (client, address, functionName, args = []) => client.readContract({ address, abi, functionName, args })
const same = (a, b) => a.toLowerCase() === b.toLowerCase()
let failures = 0
function check(ok, label, detail = '') {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures += 1
}

check(Number(await eth.getChainId()) === 1, 'Ethereum RPC is chain 1', ETH_RPC)
check(Number(await pls.getChainId()) === 369, 'PulseChain RPC is chain 369', PLS_RPC)
for (const [name, client, address] of [
  ['foreignMediator', eth, B.foreignMediator],
  ['foreignAmb', eth, B.foreignAmb],
  ['wethRouter', eth, B.wethRouter],
  ['homeMediator', pls, B.homeMediator],
  ['homeAmb', pls, B.homeAmb]
]) {
  const code = await client.getCode({ address })
  check(Boolean(code && code.length > 2), `${name} has code`, address)
}
const omni = keccak256(toHex('multi-erc-to-erc-amb')).slice(0, 10)
const amb = keccak256(toHex('arbitrary-message-bridge-core')).slice(0, 10)
check((await read(eth, B.foreignMediator, 'getBridgeMode')) === omni, 'foreign mediator mode multi-erc-to-erc-amb')
check((await read(pls, B.homeMediator, 'getBridgeMode')) === omni, 'home mediator mode multi-erc-to-erc-amb')
check((await read(eth, B.foreignAmb, 'getBridgeMode')) === amb, 'foreign AMB mode')
check((await read(pls, B.homeAmb, 'getBridgeMode')) === amb, 'home AMB mode')
check(same(await read(eth, B.foreignMediator, 'bridgeContract'), B.foreignAmb), 'foreignMediator.bridgeContract = foreignAmb')
check(same(await read(pls, B.homeMediator, 'bridgeContract'), B.homeAmb), 'homeMediator.bridgeContract = homeAmb')
check(same(await read(eth, B.foreignMediator, 'mediatorContractOnOtherSide'), B.homeMediator), 'foreign ↔ home mediator link')
check(same(await read(pls, B.homeMediator, 'mediatorContractOnOtherSide'), B.foreignMediator), 'home ↔ foreign mediator link')
check(same(await read(eth, B.wethRouter, 'WETH'), WETH), 'wethRouter.WETH = WETH')
check(same(await read(eth, B.wethRouter, 'bridge'), B.foreignMediator), 'wethRouter.bridge = foreignMediator')
console.log('     foreign AMB confirmations', await read(eth, B.foreignAmb, 'requiredBlockConfirmations'), 'signatures', await read(eth, B.foreignAmb, 'requiredSignatures'))

// Simulate the native path (no state change): a funded account calling wrapAndRelayTokens.
const funded = '0x00000000219ab540356cBB839Cbe05303d7705Fa' // beacon deposit contract, large ETH balance
const data = encodeFunctionData({ abi, functionName: 'wrapAndRelayTokens', args: ['0x000000000000000000000000000000000000dEaD'] })
try {
  await eth.call({ account: funded, to: B.wethRouter, data, value: parseEther('0.05') })
  check(true, 'eth_call wrapAndRelayTokens(0.05 ETH) succeeds')
} catch (err) {
  check(false, 'eth_call wrapAndRelayTokens(0.05 ETH) succeeds', err.shortMessage)
}

const feeManager = await read(pls, B.homeMediator, 'feeManager')
check(feeManager !== zeroAddress, 'homeMediator.feeManager', feeManager)
check((await read(pls, feeManager, 'FOREIGN_TO_HOME_FEE')) === FOREIGN_TO_HOME_FEE, 'FOREIGN_TO_HOME_FEE hash')

for (const [label, token, bridged] of ASSETS) {
  check(await read(eth, B.foreignMediator, 'isRegisteredAsNativeToken', [token]), `${label} registered as Ethereum-native`)
  check((await read(eth, B.foreignMediator, 'nativeTokenAddress', [token])) === zeroAddress, `${label} nativeTokenAddress = 0x0 (erc20 path)`)
  check(same(await read(pls, B.homeMediator, 'bridgedTokenAddress', [token]), bridged), `${label} → ${bridged} on PulseChain`)
  check(same(await read(pls, B.homeMediator, 'nativeTokenAddress', [bridged]), token), `${label} reverse mapping`)
  const [min, max, daily] = await Promise.all(['minPerTx', 'maxPerTx', 'dailyLimit'].map((fn) => read(eth, B.foreignMediator, fn, [token])))
  const [emax, edaily] = await Promise.all(['executionMaxPerTx', 'executionDailyLimit'].map((fn) => read(pls, B.homeMediator, fn, [bridged])))
  const fee = await read(pls, feeManager, 'calculateFee', [FOREIGN_TO_HOME_FEE, bridged, 10n ** 24n])
  console.log(`     ${label}: minPerTx ${min} maxPerTx ${max} dailyLimit ${daily} | execMaxPerTx ${emax} execDailyLimit ${edaily} | fee on 1e24 units ${fee}`)
}

if (failures) {
  console.error(`\n${failures} check(s) failed`)
  process.exit(1)
}
console.log('\nPulseChain bridge config verified on-chain.')
