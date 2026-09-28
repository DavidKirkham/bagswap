/**
 * 1200×630 homepage Open Graph image (public/og.png), rendered with @vercel/og and the
 * bundled Poppins font from the same card template as the burn receipts
 * (api/_lib/card.ts). Replaces the old pixel-font generator, whose glyph table had no
 * F or R and rendered "PULSECHAIN FIRST" as "PULSECHAIN  I ST".
 *
 * Usage: node --experimental-strip-types scripts/generate-og.ts   (Node 22.6+)
 * After changing the image, bump ?v= on og:image / twitter:image in index.html so X
 * and other crawlers fetch the new file instead of their cached copy.
 */
import { ImageResponse } from '@vercel/og'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { buildCard, CARD_HEIGHT, CARD_WIDTH } from '../api/_lib/card.ts'

const font = (file: string) => readFileSync(path.resolve('api/_fonts', file))
const fonts = [
  { name: 'Poppins', data: font('Poppins-Regular.ttf'), weight: 400 as const, style: 'normal' as const },
  { name: 'Poppins', data: font('Poppins-SemiBold.ttf'), weight: 600 as const, style: 'normal' as const },
  { name: 'Poppins', data: font('Poppins-Bold.ttf'), weight: 700 as const, style: 'normal' as const }
]

const image = new ImageResponse(buildCard({ kind: 'home' }) as never, { width: CARD_WIDTH, height: CARD_HEIGHT, fonts })
const out = path.resolve('public/og.png')
writeFileSync(out, Buffer.from(await image.arrayBuffer()))
console.log('Wrote', out)
