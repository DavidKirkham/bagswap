/**
 * Fonts and images for the receipt card, read from the function bundle.
 * vercel.json `functions[...].includeFiles` ships api/_fonts/** and the YBAC logo.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type Weight = 400 | 600 | 700
export type CardFont = { name: string; data: Buffer; weight: Weight; style: 'normal' }

let fontCache: CardFont[] | null = null
let logoCache: string | null | undefined

function readProjectFile(relative: string): Buffer {
  return readFileSync(join(process.cwd(), relative))
}

export function cardFonts(): CardFont[] {
  if (fontCache) return fontCache
  const load = (file: string, weight: Weight): CardFont => ({
    name: 'Poppins',
    data: readProjectFile(`api/_fonts/${file}`),
    weight,
    style: 'normal'
  })
  fontCache = [load('Poppins-Regular.ttf', 400), load('Poppins-SemiBold.ttf', 600), load('Poppins-Bold.ttf', 700)]
  return fontCache
}

/** YBAC logo as a data: URL, or undefined if the file is not in the bundle. */
export function ybacLogo(): string | undefined {
  if (logoCache !== undefined) return logoCache ?? undefined
  try {
    logoCache = `data:image/png;base64,${readProjectFile('public/tokens/ybac.png').toString('base64')}`
  } catch {
    logoCache = null
  }
  return logoCache ?? undefined
}
