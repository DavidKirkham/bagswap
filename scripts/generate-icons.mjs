import { PNG } from 'pngjs'
import { createWriteStream, mkdirSync } from 'node:fs'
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

const navy = [11, 18, 32]
const teal = [34, 211, 238]

fillRect(0, 0, size, size, navy)
fillCircle(256, 256, 236, teal)

// bag body
for (let y = 190; y < 430; y += 1) {
  const t = (y - 190) / 240
  const inset = Math.floor(18 * t)
  fillRect(150 + inset, y, 362 - inset, y + 1, navy)
}

// handle
for (let x = 210; x <= 302; x += 1) {
  const dx = x - 256
  const y = 168 - Math.floor(Math.sqrt(Math.max(0, 92 * 92 - dx * dx)) * 0.55)
  fillRect(x - 5, y, x + 5, y + 10, navy)
}

// clasp
fillRect(232, 268, 280, 282, teal)

mkdirSync(path.resolve('build'), { recursive: true })
const out = path.resolve('build/icon.png')
await new Promise((resolve, reject) => {
  png.pack().pipe(createWriteStream(out)).on('finish', resolve).on('error', reject)
})
console.log('Wrote', out)
