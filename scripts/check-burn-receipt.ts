/**
 * Burn receipts: parsing real BagSwapFeeRouter receipts, display formatting, share copy,
 * link-preview tags and the card image.
 *
 * Fixtures: all 7 fee-router swaps on PulseChain as of 2026-09-27
 * (scripts/fixtures/burn-receipts-mainnet.json, eth_getTransactionReceipt via rpc.pulsechain.com).
 * Expected ybacOut / tokenIn values were read independently from FeeSettled logs with
 * eth_getLogs; tokenOut = PLS matches the swapExactTokensForETH selector (0x156b0dac).
 *
 * Run: node --experimental-strip-types scripts/check-burn-receipt.ts   (Node 22.6+)
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { encodeAbiParameters, encodeEventTopics, getAddress, parseUnits, type Hex } from 'viem'
import {
  BAGSWAP_FEE_ROUTER,
  RECEIPT_TOKENS,
  buildBurnTweet,
  formatYbac,
  normalizeTxHash,
  parseBurnReceipt,
  pickReceiptOrigin,
  receiptImagePath,
  receiptMeta,
  receiptPath,
  receiptSymbol,
  receiptTweetUrl,
  receiptUrl,
  xIntentUrl,
  type ReceiptLike
} from '../src/lib/burnReceipt.ts'
import { injectMeta, standalonePage } from '../api/_lib/html.ts'
import { buildCard, CARD_HEIGHT, CARD_WIDTH } from '../api/_lib/card.ts'

const FORBIDDEN = /fee|0\.3|0,3|30 ?bps|router|split|treasury|%/i

// ------------------------------------------------------------------ router address
assert.equal(BAGSWAP_FEE_ROUTER, getAddress('0xa1101fd313faab56594121634acad9c7e8e6ace6'), 'router constant is EIP-55 checksummed')

// ------------------------------------------------------------------ real receipts
type Fixture = { transactionHash: Hex; status: string; logs: ReceiptLike['logs'] }
const fixtures = JSON.parse(readFileSync(new URL('./fixtures/burn-receipts-mainnet.json', import.meta.url), 'utf8')) as {
  router: string
  receipts: Fixture[]
}
assert.equal(fixtures.router, BAGSWAP_FEE_ROUTER)

const expected: Record<string, { ybac: string; inSymbol: string; outSymbol?: string }> = {
  '0x277314ac2ae465995d94789dc3ae24fc9f35e9735a2cf2dc925b5719dc7136e1': { ybac: '1.883015508948117071', inSymbol: 'HEX' },
  '0xe84a2eb5b4cb4a211f957c554f01123d85ee644791aa1a2c2b0cd8fe45ad5f7f': { ybac: '1.5', inSymbol: 'YBAC' },
  '0x9cf7b9fe240801b071e78e6508c088b154872a836e5b2114dc982ecbfe83da2d': { ybac: '28.265512862883998151', inSymbol: 'HEX', outSymbol: 'PLS' },
  '0xb705d4eb3bd96345e3eee0d8d15d3e4d4adaff2a6248c965a06f5753c9313e46': { ybac: '55.589055023229344899', inSymbol: 'HEX', outSymbol: 'PLS' },
  '0x660a41425465298d112bff4268bd4a0fa057f512f7a0ebab2a3acad4f33b2f21': { ybac: '0.909974729308325205', inSymbol: 'PLS' },
  '0x9486b70054cff2121d8749a3728d7cfbb0fa5364a8a2b801de676866b2b4bfbc': { ybac: '3.960392779537210334', inSymbol: 'USDC' },
  '0x314c7b19e2f72ef17ae8226fc5149d94f377c423cdb2944cf5a7c4280455e76c': { ybac: '3.219944864361081509', inSymbol: 'USDC', outSymbol: 'PLS' }
}
assert.equal(fixtures.receipts.length, 7)
for (const fx of fixtures.receipts) {
  const want = expected[fx.transactionHash]
  assert.ok(want, `unexpected fixture ${fx.transactionHash}`)
  const parsed = parseBurnReceipt(fx)
  assert.ok(parsed, `${fx.transactionHash} parses`)
  assert.equal(parsed.burned, true, `${fx.transactionHash} burned`)
  assert.equal(parsed.ybacBurned, parseUnits(want.ybac, 18), `${fx.transactionHash} ybacOut`)
  assert.equal(parsed.inSymbol, want.inSymbol, `${fx.transactionHash} tokenIn`)
  if (want.outSymbol) assert.equal(parsed.outSymbol, want.outSymbol, `${fx.transactionHash} tokenOut`)
  assert.notEqual(parsed.inSymbol, parsed.outSymbol)
  // Checksummed and lowercase router arguments both work.
  assert.deepEqual(parseBurnReceipt(fx, BAGSWAP_FEE_ROUTER.toLowerCase()), parsed)
}

const sample = fixtures.receipts.find((fx) => fx.transactionHash.startsWith('0x9cf7'))!
const sampleParsed = parseBurnReceipt(sample)!
assert.equal(formatYbac(sampleParsed.ybacBurned), '28.26')

// Wrong router address, reverted tx, and spoofed logs from another contract → no receipt.
assert.equal(parseBurnReceipt(sample, '0x0000000000000000000000000000000000000001'), null, 'other router ignored')
assert.equal(parseBurnReceipt({ ...sample, status: 'reverted' }), null, 'reverted tx has no receipt')
const spoofed = { ...sample, logs: sample.logs.map((log) => ({ ...log, address: '0x1111111111111111111111111111111111111111' })) }
assert.equal(parseBurnReceipt(spoofed), null, 'same events from another address are ignored')

// ------------------------------------------------------------------ burned = false
const FEE_SETTLED = {
  type: 'event',
  name: 'FeeSettled',
  inputs: [
    { name: 'payer', type: 'address', indexed: true },
    { name: 'tokenIn', type: 'address', indexed: true },
    { name: 'feeAmount', type: 'uint256', indexed: false },
    { name: 'treasuryAmount', type: 'uint256', indexed: false },
    { name: 'burnAmount', type: 'uint256', indexed: false },
    { name: 'ybacOut', type: 'uint256', indexed: false },
    { name: 'burned', type: 'bool', indexed: false }
  ]
} as const
const payer = '0x2222222222222222222222222222222222222222'
const usdc = '0x15D38573d2feeb82e7ad5187aB8c1D52810B1f07'
function settledLog(burned: boolean, ybacOut: bigint) {
  return {
    address: BAGSWAP_FEE_ROUTER,
    topics: encodeEventTopics({ abi: [FEE_SETTLED], eventName: 'FeeSettled', args: { payer, tokenIn: usdc } }) as Hex[],
    data: encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'bool' }],
      [3000n, 3000n, 0n, ybacOut, burned]
    )
  }
}
const swapLog = sample.logs.find(
  (log) => log.address.toLowerCase() === BAGSWAP_FEE_ROUTER.toLowerCase() && log.topics.length === 4
)!
const failedBurn = parseBurnReceipt({ status: 'success', logs: [settledLog(false, 0n), swapLog] })
assert.ok(failedBurn)
assert.equal(failedBurn.burned, false, 'burned=false → plain swap')
assert.equal(failedBurn.ybacBurned, 0n)
assert.equal(receiptTweetUrl(sample.transactionHash, failedBurn), null, 'no Post to X without a burn')
assert.equal(parseBurnReceipt({ status: 'success', logs: [settledLog(true, 0n), swapLog] })?.burned, false, 'burned with 0 YBAC → plain')
assert.equal(parseBurnReceipt({ status: 'success', logs: [settledLog(true, 5n)] }), null, 'FeeSettled alone is not enough')

// ------------------------------------------------------------------ formatting
assert.equal(formatYbac(0n), '0')
assert.equal(formatYbac(parseUnits('1.5', 18)), '1.50')
assert.equal(formatYbac(parseUnits('55.589055023229344899', 18)), '55.58', 'rounds down, never overstates')
assert.equal(formatYbac(parseUnits('1234567.891', 18)), '1,234,567.89')
assert.equal(formatYbac(parseUnits('0.909974729308325205', 18)), '0.9099')
assert.equal(formatYbac(parseUnits('0.000123456', 18)), '0.0001234')
assert.equal(formatYbac(parseUnits('0.5', 18)), '0.5')
assert.equal(formatYbac(1n), '0.000000000000000001')

// ------------------------------------------------------------------ symbols
const list = JSON.parse(readFileSync(new URL('../public/tokenlist.json', import.meta.url), 'utf8')) as {
  tokens: { chainId: number; address: string; symbol: string; decimals: number }[]
}
for (const token of list.tokens.filter((t) => t.chainId === 369)) {
  assert.deepEqual(RECEIPT_TOKENS[token.address.toLowerCase()], { symbol: token.symbol, decimals: token.decimals }, `${token.symbol} in receipt allow-list`)
}
assert.equal(Object.keys(RECEIPT_TOKENS).length, list.tokens.filter((t) => t.chainId === 369).length + 1, 'allow-list = token list + PLS')
assert.equal(receiptSymbol('0x0000000000000000000000000000000000000000'), 'PLS')
assert.equal(receiptSymbol('0x3ca80d83277e721171284667829c686527b8b3c5'), '0x3ca8…b3c5', 'unknown token → short address')
assert.equal(receiptSymbol('0x3ca80d83277e721171284667829c686527b8b3c5'.toUpperCase().replace('0X', '0x')), '0x3ca8…b3c5', 'checksummed whatever the input case')

// ------------------------------------------------------------------ share copy
const tweet = buildBurnTweet({ amount: '28.26', inSymbol: 'HEX', outSymbol: 'PLS' })
assert.equal(tweet, '🔥 Just burned 28.26 YBAC swapping HEX → PLS on BagSwap. Swap on PulseChain at bagswap.me')
assert.doesNotMatch(tweet, FORBIDDEN)
for (const fx of fixtures.receipts) {
  const parsed = parseBurnReceipt(fx)!
  const url = receiptTweetUrl(fx.transactionHash, parsed)!
  const params = new URL(url).searchParams
  assert.equal(new URL(url).origin + new URL(url).pathname, 'https://x.com/intent/post')
  assert.equal(params.get('url'), `https://bagswap.me/receipt/${fx.transactionHash}`)
  assert.equal(
    params.get('text'),
    `🔥 Just burned ${formatYbac(parsed.ybacBurned)} YBAC swapping ${parsed.inSymbol} → ${parsed.outSymbol} on BagSwap. Swap on PulseChain at bagswap.me`
  )
  assert.doesNotMatch(params.get('text')!, FORBIDDEN)
  const meta = receiptMeta(parsed)
  assert.doesNotMatch(meta.title + meta.description, FORBIDDEN)
}
for (const meta of [receiptMeta(null), receiptMeta(failedBurn)]) assert.doesNotMatch(meta.title + meta.description, FORBIDDEN)
assert.equal(xIntentUrl('a & b', 'https://bagswap.me/x'), 'https://x.com/intent/post?text=a+%26+b&url=https%3A%2F%2Fbagswap.me%2Fx')

// ------------------------------------------------------------------ links / origin
const TX = sample.transactionHash
assert.equal(normalizeTxHash(`  ${TX.toUpperCase().replace('0X', '0x')} `), TX)
assert.equal(normalizeTxHash('0x1234'), null)
assert.equal(normalizeTxHash('<script>'), null)
assert.equal(receiptPath(TX), `/receipt/${TX}`)
assert.equal(receiptUrl(TX), `https://bagswap.me/receipt/${TX}`)
assert.equal(receiptImagePath(TX), `/api/receipt-image?tx=${TX}&v=1`)
assert.equal(pickReceiptOrigin({ protocol: 'https:', hostname: 'bagswap.me', origin: 'https://bagswap.me' }), 'https://bagswap.me')
assert.equal(
  pickReceiptOrigin({ protocol: 'https:', hostname: 'bagswap-git-x.vercel.app', origin: 'https://bagswap-git-x.vercel.app' }),
  'https://bagswap-git-x.vercel.app'
)
assert.equal(pickReceiptOrigin({ protocol: 'file:', hostname: '', origin: 'null' }), 'https://bagswap.me', 'desktop app')
assert.equal(pickReceiptOrigin({ protocol: 'http:', hostname: '127.0.0.1', origin: 'http://127.0.0.1:3000' }), 'http://127.0.0.1:3000', 'local vercel dev')
assert.equal(pickReceiptOrigin({ protocol: 'http:', hostname: 'bagswap.me', origin: 'http://bagswap.me' }), 'https://bagswap.me', 'plain http elsewhere → bagswap.me')
assert.equal(pickReceiptOrigin({ protocol: 'https:', hostname: 'evil.example', origin: 'https://evil.example' }), 'https://bagswap.me')
assert.equal(pickReceiptOrigin(null), 'https://bagswap.me')

// ------------------------------------------------------------------ link-preview tags
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
assert.doesNotMatch(indexHtml.match(/name="description"\s+content="([^"]*)"/)![1], FORBIDDEN, 'homepage description has no fee wording')
assert.match(indexHtml, /property="og:image" content="https:\/\/bagswap\.me\/og\.png\?v=2"/, 'versioned og:image')
assert.match(indexHtml, /name="twitter:image" content="https:\/\/bagswap\.me\/og\.png\?v=2"/, 'versioned twitter:image')

const meta = {
  ...receiptMeta(sampleParsed),
  url: `https://bagswap.me${receiptPath(TX)}`,
  image: `https://bagswap.me${receiptImagePath(TX)}`
}
const injected = injectMeta(indexHtml, meta)
const count = (re: RegExp) => (injected.match(re) ?? []).length
assert.equal(count(/<title>/g), 1)
for (const key of ['og:title', 'og:description', 'og:url', 'og:image', 'og:image:width', 'og:image:height']) {
  assert.equal(count(new RegExp(`property="${key}"`, 'g')), 1, `${key} once`)
}
for (const key of ['description', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) {
  assert.equal(count(new RegExp(`name="${key}"`, 'g')), 1, `${key} once`)
}
assert.match(injected, /<title>🔥 28\.26 YBAC burned on BagSwap<\/title>/)
assert.match(injected, new RegExp(`property="og:image" content="https://bagswap\\.me/api/receipt-image\\?tx=${TX}&amp;v=1"`))
assert.match(injected, new RegExp(`name="twitter:image" content="https://bagswap\\.me/api/receipt-image\\?tx=${TX}&amp;v=1"`))
assert.match(injected, /<div id="root"><\/div>/, 'SPA root kept')
assert.match(injected, /src="\/src\/main\.tsx"/, 'SPA script kept')
const hostile = injectMeta(indexHtml, { title: '"><script>x</script>', description: 'a', url: 'u', image: 'i' })
assert.doesNotMatch(hostile, /<script>x<\/script>/, 'meta values are escaped')
const standalone = standalonePage(meta, { tx: TX, explorer: `https://scan.pulsechain.com/tx/${TX}` })
assert.match(standalone, /property="og:image" content="https:\/\/bagswap\.me\/api\/receipt-image/)
assert.doesNotMatch(standalone, /<script/i, 'fallback page needs no script (CSP)')

// ------------------------------------------------------------------ card
const cardJson = JSON.stringify(buildCard({ kind: 'burn', amount: '28.26', inSymbol: 'HEX', outSymbol: 'PLS', txShort: '0x9cf7b9…83da2d', date: 'Sep 23, 2026' }))
assert.match(cardJson, /28\.26/)
assert.match(cardJson, /YBAC BURNED/)
assert.match(cardJson, /bagswap\.me/)
assert.doesNotMatch(cardJson.replace(/"[a-z-]+":/gi, ''), /fee|router|treasury|split|0x2222/i, 'no fee wording, no wallet on the card')
const plainCard = JSON.stringify(buildCard({ kind: 'swap', inSymbol: 'HEX', outSymbol: 'PLS', txShort: 't' }))
assert.doesNotMatch(plainCard, /BURNED|YBAC/, 'plain swap card has no burn number')

// Render a real PNG with the bundled Poppins fonts (what /api/receipt-image does).
const { ImageResponse } = await import('@vercel/og')
const font = (file: string) => readFileSync(new URL(`../api/_fonts/${file}`, import.meta.url))
const image = new ImageResponse(buildCard({ kind: 'burn', amount: '28.26', inSymbol: 'HEX', outSymbol: 'PLS', txShort: 't' }) as never, {
  width: CARD_WIDTH,
  height: CARD_HEIGHT,
  fonts: [
    { name: 'Poppins', data: font('Poppins-Regular.ttf'), weight: 400, style: 'normal' },
    { name: 'Poppins', data: font('Poppins-SemiBold.ttf'), weight: 600, style: 'normal' },
    { name: 'Poppins', data: font('Poppins-Bold.ttf'), weight: 700, style: 'normal' }
  ]
})
const png = Buffer.from(await image.arrayBuffer())
assert.equal(png.subarray(1, 4).toString('ascii'), 'PNG')
assert.equal(png.readUInt32BE(16), 1200)
assert.equal(png.readUInt32BE(20), 630)

console.log('burn receipt checks passed')
