/**
 * Live eth_call checks for the official PulseChain bridge addresses in
 * src/config/bridge.ts — both directions. Read-only (eth_call / eth_estimateGas /
 * receipts only; never sends a transaction). Run: npm run verify:bridge
 * (needs Node 22.6+: it imports the app's TypeScript claim builder).
 */
import {
  createPublicClient,
  decodeFunctionData,
  http,
  keccak256,
  parseAbi,
  parseAbiItem,
  parseEther,
  encodeFunctionData,
  toFunctionSelector,
  toHex,
  zeroAddress
} from 'viem'
import {
  BRIDGE_ASSETS,
  HOME_TO_FOREIGN_FEE as CFG_HOME_TO_FOREIGN_FEE,
  PULSECHAIN_BRIDGE
} from '../src/config/bridge.ts'
import {
  buildClaimCall,
  buildReverseSendCall,
  decodeSignedCount,
  describeReverseMessage,
  extractSignatureRequest,
  messageHash
} from '../src/lib/bridgeReverse.ts'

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
  'function HOME_TO_FOREIGN_FEE() view returns (bytes32)',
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

// =================================================== PulseChain → Ethereum (reverse)
console.log('\n--- PulseChain → Ethereum ---')
const HOME_TO_FOREIGN_FEE = '0x741ede137d0537e88e0ea0ff25b1f22d837903dbbee8980b4a06e8523247ee26'
check(HOME_TO_FOREIGN_FEE === keccak256(toHex('homeToForeignFee')), 'HOME_TO_FOREIGN_FEE = keccak256("homeToForeignFee")')
check(CFG_HOME_TO_FOREIGN_FEE === HOME_TO_FOREIGN_FEE, 'config HOME_TO_FOREIGN_FEE matches')
for (const [key, value] of Object.entries(B)) check(same(PULSECHAIN_BRIDGE[key], value), `config ${key} matches verify list`)
check((await read(pls, feeManager, 'HOME_TO_FOREIGN_FEE')) === HOME_TO_FOREIGN_FEE, 'feeManager.HOME_TO_FOREIGN_FEE hash')

const rabi = parseAbi([
  'function validatorContract() view returns (address)',
  'function validatorList() view returns (address[])',
  'function requiredSignatures() view returns (uint256)',
  'function requiredBlockConfirmations() view returns (uint256)',
  'function implementation() view returns (address)',
  'function bridgeContract() view returns (address)',
  'function isBridge(address) view returns (bool)',
  'function totalSupply() view returns (uint256)',
  'function mediatorBalance(address) view returns (uint256)',
  'function minPerTx(address) view returns (uint256)',
  'function maxPerTx(address) view returns (uint256)',
  'function dailyLimit(address) view returns (uint256)',
  'function executionMaxPerTx(address) view returns (uint256)',
  'function executionDailyLimit(address) view returns (uint256)',
  'function numMessagesSigned(bytes32) view returns (uint256)',
  'function signature(bytes32,uint256) view returns (bytes)',
  'function relayedMessages(bytes32) view returns (bool)',
  'function messageCallStatus(bytes32) view returns (bool)',
  'function requiredSignatures() view returns (uint256)'
])
const rread = (client, address, functionName, args = []) => client.readContract({ address, abi: rabi, functionName, args })

const homeReq = await rread(pls, B.homeAmb, 'requiredSignatures')
const foreignReq = await rread(eth, B.foreignAmb, 'requiredSignatures')
check(homeReq === foreignReq && homeReq > 0n, 'home/foreign AMB requiredSignatures agree', String(homeReq))
const hv = await rread(pls, B.homeAmb, 'validatorContract')
const fv = await rread(eth, B.foreignAmb, 'validatorContract')
const [hl, fl] = await Promise.all([rread(pls, hv, 'validatorList'), rread(eth, fv, 'validatorList')])
check(
  hl.length === fl.length && hl.every((a) => fl.some((b) => same(a, b))),
  'same validator set on both AMBs',
  `${hl.length} validators, ${homeReq} required`
)
console.log('     home AMB confirmations', await rread(pls, B.homeAmb, 'requiredBlockConfirmations'))

const hasSelectors = async (client, proxy, label, sigs) => {
  const impl = await rread(client, proxy, 'implementation')
  const code = await client.getCode({ address: impl })
  for (const sig of sigs) check(Boolean(code?.includes(toFunctionSelector(sig).slice(2))), `${label} impl has ${sig}`, impl)
}
await hasSelectors(eth, B.foreignAmb, 'foreign AMB', [
  'safeExecuteSignaturesWithAutoGasLimit(bytes,bytes)',
  'relayedMessages(bytes32)',
  'messageCallStatus(bytes32)'
])
await hasSelectors(pls, B.homeAmb, 'home AMB', [
  'numMessagesSigned(bytes32)',
  'signature(bytes32,uint256)',
  'isAlreadyProcessed(uint256)'
])
await hasSelectors(pls, B.homeMediator, 'home mediator', ['onTokenTransfer(address,uint256,bytes)', 'minPerTx(address)', 'totalSpentPerDay(address,uint256)'])
await hasSelectors(eth, B.foreignMediator, 'foreign mediator', ['executionMaxPerTx(address)', 'totalExecutedPerDay(address,uint256)'])
const routerCode = await eth.getCode({ address: B.wethRouter })
check(routerCode.includes(toFunctionSelector('onTokenBridged(address,uint256,bytes)').slice(2)), 'wethRouter has onTokenBridged (unwrap to ETH)')

for (const asset of BRIDGE_ASSETS) {
  const label = asset.pulseSymbol
  const pulse = asset.pulseAddress
  check(same(await rread(pls, pulse, 'bridgeContract'), B.homeMediator), `${label}: token.bridgeContract = homeMediator`)
  check(await rread(pls, pulse, 'isBridge', [B.homeMediator]), `${label}: token.isBridge(homeMediator)`)
  const [min, max, daily] = await Promise.all(['minPerTx', 'maxPerTx', 'dailyLimit'].map((fn) => rread(pls, B.homeMediator, fn, [pulse])))
  const [emax, edaily] = await Promise.all(['executionMaxPerTx', 'executionDailyLimit'].map((fn) => rread(eth, B.foreignMediator, fn, [asset.ethBridgeToken])))
  check(min > 0n && max >= min && daily >= max, `${label}: home limits sane`)
  check(emax >= min && edaily >= emax, `${label}: foreign execution limits sane`)
  const probe = 10n ** BigInt(asset.decimals)
  const fee = await read(pls, feeManager, 'calculateFee', [HOME_TO_FOREIGN_FEE, pulse, probe])
  check(fee < probe / 10n, `${label}: home→foreign fee < 10%`, `${Number((fee * 1_000_000n) / probe) / 10_000}%`)
  const [locked, supply] = await Promise.all([
    rread(eth, B.foreignMediator, 'mediatorBalance', [asset.ethBridgeToken]),
    rread(pls, pulse, 'totalSupply')
  ])
  check(locked >= supply, `${label}: Ethereum mediatorBalance ≥ PulseChain supply (fully backed)`)
  console.log(`     ${label}: minPerTx ${min} maxPerTx ${max} dailyLimit ${daily} | execMaxPerTx ${emax} execDailyLimit ${edaily} | fee per 1 token ${fee}`)
}

// Real historical PulseChain → Ethereum transfers: rebuild send + claim with the app code and compare.
const erc677 = parseAbi(['function transferAndCall(address to, uint256 value, bytes data) returns (bool)'])
const claimAbi = parseAbi(['function safeExecuteSignaturesWithAutoGasLimit(bytes,bytes)', 'function executeSignatures(bytes,bytes)'])
const HISTORY = [
  ['USDC', '0x8d813dc36d892a365de847ba3390223265fae7eaf249f553264e9ea2c7d1a17c', '0x53b067d88e103e09840519fffdfbea115a2dc08dfa050f790bd0f3409e55e0d2'],
  ['WETH→ETH', '0x6f5ae28cae6092cb151720393c0b1deb71296acb755279f92b5dee18aaa24d11', '0x39bc5711777e14c1aac643a0889363bca41dc1c324154d880844047625991d1d'],
  ['eHEX→HEX', '0x51221cab95c425d49f9c706a7f22ff542caee227b0cf35a888fdfe9b21995677', '0x9ade3eb08c1ebf5b5473ff4dc5d6f21d3ad2c0dc30fa1df8417577701ebc1ebb'],
  ['DAI', '0x99bd7559c6fa7a230d04dcbc3bc83ca58953b442379ee6836e964a2ccf3ced78', '0x7fb263edbad0e983fa74ad416fea68461119cbaf39c12037cc6c746bc9101394'],
  ['USDT', '0x2d931fc218c5d4a7044183a44d30d00dfc497205a6d53d883ecffe42660a73be', '0x352e894401f82ac657bfbd4db7d89f42d62d166cbfda094b3d81462c10c8f678']
]
async function signaturesFor(message) {
  const hash = messageHash(message)
  const state = decodeSignedCount(await rread(pls, B.homeAmb, 'numMessagesSigned', [hash]))
  const sigs = []
  for (let i = 0n; i < homeReq; i += 1n) sigs.push(await rread(pls, B.homeAmb, 'signature', [hash, i]))
  return { state, sigs: sigs.filter((s) => s !== '0x') }
}
for (const [label, pulseTx, ethTx] of HISTORY) {
  const [tx, receipt, claimTx] = await Promise.all([
    pls.getTransaction({ hash: pulseTx }),
    pls.getTransactionReceipt({ hash: pulseTx }),
    eth.getTransaction({ hash: ethTx })
  ])
  const req = extractSignatureRequest(receipt.logs)
  if (!req) {
    check(false, `${label}: message found in PulseChain receipt`)
    continue
  }
  const info = describeReverseMessage(req.encodedData)
  const sent = decodeFunctionData({ abi: erc677, data: tx.input })
  const rebuilt = buildReverseSendCall(info.asset, sent.args[1], info.recipient, { unwrapEth: info.unwrapEth })
  check(
    same(rebuilt.address, tx.to) && encodeFunctionData({ abi: rebuilt.abi, functionName: rebuilt.functionName, args: rebuilt.args }) === tx.input.toLowerCase(),
    `${label}: app's send tx == real PulseChain tx`,
    pulseTx.slice(0, 12)
  )
  const { state, sigs } = await signaturesFor(req.encodedData)
  check(state.collected && sigs.length === Number(homeReq), `${label}: ${sigs.length}/${homeReq} signatures collected on PulseChain`)
  const claim = buildClaimCall(req.encodedData, sigs, Number(homeReq))
  const ours = encodeFunctionData({ abi: claim.abi, functionName: claim.functionName, args: claim.args })
  const theirs = decodeFunctionData({ abi: claimAbi, data: claimTx.input })
  check(same(claimTx.to, B.foreignAmb), `${label}: real claim went to the Ethereum AMB`)
  check(
    theirs.args[0].toLowerCase() === claim.args[0].toLowerCase() && theirs.args[1].toLowerCase() === claim.args[1].toLowerCase(),
    `${label}: app's claim (message + packed signatures) == real Ethereum claim`,
    `${ethTx.slice(0, 12)} ${theirs.functionName}${theirs.functionName === claim.functionName ? ` (calldata ${ours === claimTx.input.toLowerCase() ? 'identical' : 'differs'})` : ''}`
  )
  check(await rread(eth, B.foreignAmb, 'relayedMessages', [req.messageId]), `${label}: relayedMessages = true (double claim is detected)`)
  check(await rread(eth, B.foreignAmb, 'messageCallStatus', [req.messageId]), `${label}: messageCallStatus = true`)
  try {
    await eth.call({ account: info.recipient, to: B.foreignAmb, data: ours })
    check(false, `${label}: re-claim reverts`)
  } catch {
    check(true, `${label}: re-claim reverts (already processed)`)
  }
}

// Live: a signed-but-unclaimed message must simulate successfully; a tampered one must revert.
const reqEvent = parseAbiItem('event UserRequestForSignature(bytes32 indexed messageId, bytes encodedData)')
const head = await pls.getBlockNumber()
let simulated = false
for (let i = 0n; i < 12n && !simulated; i += 1n) {
  const toBlock = head - 100n - i * 2_000n // ≥100 blocks old so signatures had time
  let logs = []
  try {
    logs = await pls.getLogs({ address: B.homeAmb, event: reqEvent, fromBlock: toBlock - 1_999n, toBlock })
  } catch {
    continue
  }
  for (const log of logs.reverse()) {
    let info
    try {
      info = describeReverseMessage(log.args.encodedData)
    } catch {
      continue // not one of our assets
    }
    if (await rread(eth, B.foreignAmb, 'relayedMessages', [log.args.messageId])) continue
    const { state, sigs } = await signaturesFor(log.args.encodedData)
    if (!state.collected) continue
    const claim = buildClaimCall(log.args.encodedData, sigs, Number(homeReq))
    const data = encodeFunctionData({ abi: claim.abi, functionName: claim.functionName, args: claim.args })
    try {
      const gas = await eth.estimateGas({ account: '0x000000000000000000000000000000000000dEaD', to: B.foreignAmb, data })
      check(true, `live unclaimed ${info.asset.pulseSymbol} message ${log.args.messageId.slice(-8)}: claim simulates`, `estimateGas ${gas}`)
    } catch (err) {
      check(false, 'live unclaimed message: claim simulates', err.shortMessage)
    }
    const packed = claim.args[1]
    const tampered = `${packed.slice(0, -2)}${packed.endsWith('00') ? '01' : '00'}`
    const bad = encodeFunctionData({ abi: claim.abi, functionName: claim.functionName, args: [claim.args[0], tampered] })
    try {
      await eth.call({ account: '0x000000000000000000000000000000000000dEaD', to: B.foreignAmb, data: bad })
      check(false, 'tampered signature reverts')
    } catch {
      check(true, 'tampered signature reverts')
    }
    simulated = true
    break
  }
}
if (!simulated) console.log('SKIP live claim simulation — no signed-but-unclaimed transfer of a listed asset in the last ~24k PulseChain blocks')

if (failures) {
  console.error(`\n${failures} check(s) failed`)
  process.exit(1)
}
console.log('\nPulseChain bridge config verified on-chain (both directions).')
