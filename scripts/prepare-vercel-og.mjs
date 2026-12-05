/**
 * @vercel/og 1.0.3's Node bundle fails on import with
 * 'Dynamic require of "fs" is not supported' and is missing dist/hb.wasm
 * (https://github.com/vercel/satori/issues/801).
 *
 * Remove this script once a later @vercel/og release loads the wasm correctly.
 */
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(root, 'package.json'))

const EXPECTED = {
  '@vercel/og': '1.0.3',
  satori: '0.33.5',
  harfbuzzjs: '0.10.0'
}
const WASM_SHA256 = 'd2ab975172d6103e7624e8f7f03fea2316eca6fe562e1b80fc7f7058b283a6d0'
const OLD = `          var fs3 = __require("fs");\n          scriptDirectory = __dirname + "/";`
const NEW = `          var fs3 = fs2;\n          scriptDirectory = fileURLToPath(new URL("./", import.meta.url));`

function fail(message) {
  console.error(message)
  process.exit(1)
}

function versionOf(name) {
  try {
    return require(`${name}/package.json`).version
  } catch (error) {
    fail(`cannot read ${name} version: ${error instanceof Error ? error.message : error}`)
  }
}

for (const [name, expected] of Object.entries(EXPECTED)) {
  const actual = versionOf(name)
  if (actual !== expected) fail(`${name} is ${actual}, expected ${expected}`)
}

const wasmSource = join(root, 'node_modules/harfbuzzjs/hb.wasm')
let wasm
try {
  wasm = readFileSync(wasmSource)
} catch (error) {
  fail(`cannot read ${wasmSource}: ${error instanceof Error ? error.message : error}`)
}
const hash = createHash('sha256').update(wasm).digest('hex')
if (hash !== WASM_SHA256) fail(`harfbuzzjs hb.wasm sha256 is ${hash}, expected ${WASM_SHA256}`)

const ogDist = join(root, 'node_modules/@vercel/og/dist')
copyFileSync(wasmSource, join(ogDist, 'hb.wasm'))

const bundlePath = join(ogDist, 'index.node.js')
let source
try {
  source = readFileSync(bundlePath, 'utf8')
} catch (error) {
  fail(`cannot read ${bundlePath}: ${error instanceof Error ? error.message : error}`)
}

if (!source.includes('import fs2 from "fs";') || !source.includes('import { fileURLToPath } from "url";')) {
  fail('index.node.js is missing the fs2 or fileURLToPath import this patch relies on')
}

const oldCount = source.split(OLD).length - 1
const newCount = source.split(NEW).length - 1
if (oldCount === 0 && newCount === 1) {
  console.log('already applied')
  process.exit(0)
}
if (oldCount !== 1 || newCount !== 0) {
  fail(`refusing to patch index.node.js (unpatched=${oldCount}, patched=${newCount})`)
}

writeFileSync(bundlePath, source.replace(OLD, NEW))
console.log('patched @vercel/og dist/index.node.js and copied hb.wasm')
