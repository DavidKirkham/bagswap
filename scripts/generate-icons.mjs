import { PNG } from 'pngjs'
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const size = 512
const png = new PNG({ width: size, height: size })

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= size || y >= size) return
  const idx = (size * y + x) << 2
  png.data[idx] = r
  png.data[idx + 1] = g
  png.data[idx + 2] = b
  png.data[idx + 3] = a
}

function fillRect(x0, y0, x1, y1, color) {
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) setPixel(x, y, ...color)
  }
}

function fillCircle(cx, cy, radius, color) {
  for (let y = -radius; y <= radius; y += 1) {
    for (let x = -radius; x <= radius; x += 1) {
      if (x * x + y * y <= radius * radius) setPixel(cx + x, cy + y, ...color)
    }
  }
}

const espresso = [15, 11, 8]
const amber = [245, 165, 36]
const kraft = [243, 230, 212]

fillRect(0, 0, size, size, espresso)
fillCircle(256, 256, 236, amber)

// bag body
for (let y = 190; y < 430; y += 1) {
  const t = (y - 190) / 240
  const inset = Math.floor(18 * t)
  fillRect(150 + inset, y, 362 - inset, y + 1, espresso)
}

// handle
for (let x = 210; x <= 302; x += 1) {
  const dx = x - 256
  const y = 168 - Math.floor(Math.sqrt(Math.max(0, 92 * 92 - dx * dx)) * 0.55)
  fillRect(x - 5, y, x + 5, y + 10, espresso)
}

// clasp
fillRect(232, 268, 280, 282, amber)

mkdirSync(path.resolve('build'), { recursive: true })
mkdirSync(path.resolve('public'), { recursive: true })
const out = path.resolve('build/icon.png')
await new Promise((resolve, reject) => {
  png.pack().pipe(createWriteStream(out)).on('finish', resolve).on('error', reject)
})
writeFileSync(
  path.resolve('public/og.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#0F0B08"/>
  <rect x="80" y="90" width="1040" height="450" rx="36" fill="#F3E6D4"/>
  <text x="160" y="280" font-size="86" font-family="Georgia, serif" fill="#0F0B08">BagSwap</text>
  <text x="160" y="360" font-size="36" font-family="Georgia, serif" fill="#3A2A1C">PulseChain DEX · chain 369</text>
  <circle cx="980" cy="250" r="70" fill="#F5A524"/>
</svg>`
)
console.log('Wrote', out)
