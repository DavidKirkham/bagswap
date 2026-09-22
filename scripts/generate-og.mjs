/**
 * 1200×630 Open Graph image (espresso / kraft / amber).
 * Usage: node scripts/generate-og.mjs
 */
import { PNG } from 'pngjs'
import { createWriteStream } from 'node:fs'
import path from 'node:path'

const W = 1200
const H = 630
const png = new PNG({ width: W, height: H })

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= W || y >= H) return
  const idx = (W * y + x) << 2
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

function roundRect(x, y, w, h, r, color) {
  fillRect(x + r, y, x + w - r, y + h, color)
  fillRect(x, y + r, x + w, y + h - r, color)
  fillCircle(x + r, y + r, r, color)
  fillCircle(x + w - r, y + r, r, color)
  fillCircle(x + r, y + h - r, r, color)
  fillCircle(x + w - r, y + h - r, r, color)
}

const GLYPHS = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000']
}

function drawText(text, x, y, scale, color) {
  let cx = x
  for (const ch of text.toUpperCase()) {
    const glyph = GLYPHS[ch] || GLYPHS[' ']
    for (let gy = 0; gy < 7; gy += 1) {
      for (let gx = 0; gx < 5; gx += 1) {
        if (glyph[gy][gx] === '1') {
          fillRect(cx + gx * scale, y + gy * scale, cx + (gx + 1) * scale, y + (gy + 1) * scale, color)
        }
      }
    }
    cx += 6 * scale
  }
}

const espresso = [15, 11, 8]
const amber = [245, 165, 36]
const kraft = [243, 230, 212]
const ink = [26, 18, 12]
const muted = [58, 42, 28]

fillRect(0, 0, W, H, espresso)
roundRect(72, 72, 1056, 486, 36, kraft)
drawText('BAGSWAP', 130, 200, 10, ink)
drawText('MULTI-CHAIN DEX', 130, 300, 5, muted)
drawText('PULSECHAIN FIRST', 130, 360, 4, muted)

fillCircle(980, 250, 78, amber)
for (let y = 210; y < 360; y += 1) {
  const t = (y - 210) / 150
  const inset = Math.floor(12 * t)
  fillRect(918 + inset, y, 1042 - inset, y + 1, espresso)
}
for (let x = 948; x <= 1012; x += 1) {
  const dx = x - 980
  const hy = 198 - Math.floor(Math.sqrt(Math.max(0, 52 * 52 - dx * dx)) * 0.55)
  fillRect(x - 4, hy, x + 4, hy + 8, espresso)
}
fillRect(962, 268, 998, 280, amber)

const out = path.resolve('public/og.png')
await new Promise((resolve, reject) => {
  png.pack().pipe(createWriteStream(out)).on('finish', resolve).on('error', reject)
})
console.log('Wrote', out)
