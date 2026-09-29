/**
 * Web Analytics wiring: web-only gating, URL scrubbing (no WalletConnect URIs or amounts leave
 * the page), and that the production bundle actually calls inject() from main.tsx.
 *
 * Run: npm run test:analytics   (Node 22.6+; run `npm run build` first for the bundle check)
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { scrubEvent, scrubUrl, shouldTrack } from '../src/lib/analytics.ts'

assert.equal(shouldTrack({ prod: true, protocol: 'https:', isDesktop: false }), true)
assert.equal(shouldTrack({ prod: true, protocol: 'http:', isDesktop: false }), true)
assert.equal(shouldTrack({ prod: false, protocol: 'https:', isDesktop: false }), false, 'vite dev')
assert.equal(shouldTrack({ prod: true, protocol: 'file:', isDesktop: false }), false, 'Electron file:// build')
assert.equal(shouldTrack({ prod: true, protocol: 'http:', isDesktop: true }), false, 'Electron (desktop preload)')
assert.equal(shouldTrack({ prod: true, protocol: 'bagswap:', isDesktop: false }), false)
console.log('  ✓ tracks the web build only (not desktop, not dev)')

const tx = '0x9cf7b9fe240801b071e78e6508c088b154872a836e5b2114dc982ecbfe83da2d'
assert.equal(scrubUrl(`https://bagswap.me/receipt/${tx}`), `https://bagswap.me/receipt/${tx}`)
assert.equal(scrubUrl('https://bagswap.me/bridge?direction=pulsechain&asset=USDC'), 'https://bagswap.me/bridge')
assert.equal(scrubUrl('https://bagswap.me/pool'), 'https://bagswap.me/pool')
assert.equal(scrubUrl('https://bagswap.me/swap?chain=369&from=PLS&to=YBAC&amount=1000'), 'https://bagswap.me/swap')
assert.equal(
  scrubUrl('https://bagswap.me/swap?uri=wc%3Aabc%402%3FsymKey%3Dsecret&wc=wc:abc@2?symKey=secret'),
  'https://bagswap.me/swap',
  'WalletConnect pairing URIs never sent'
)
assert.equal(
  scrubUrl('https://bagswap.me/?utm_source=x&utm_campaign=launch&ref=abc#top'),
  'https://bagswap.me/?utm_source=x&utm_campaign=launch'
)
assert.equal(scrubUrl('not a url?x=1'), 'not a url')
assert.deepEqual(scrubEvent({ type: 'pageview', url: 'https://bagswap.me/swap?amount=5' }), { type: 'pageview', url: 'https://bagswap.me/swap' })
console.log('  ✓ strips query strings (keeps utm_*), keeps paths like /receipt/<tx>')

const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8')
assert.equal((main.match(/startAnalytics\(\)/g) ?? []).length, 1, 'called exactly once at startup')
const assets = new URL('../dist/assets/', import.meta.url)
if (existsSync(assets)) {
  const js = readdirSync(assets).filter((f) => f.endsWith('.js')).map((f) => readFileSync(new URL(f, assets), 'utf8')).join('\n')
  assert.ok(js.includes('/_vercel/insights/script.js'), 'bundle loads the same-origin insights script (CSP script-src self)')
  console.log('  ✓ production bundle includes inject() with the same-origin script')
} else {
  console.log('  - dist/ missing; bundle check skipped (run npm run build)')
}
console.log('check-analytics: ok')
