/**
 * GET /api/receipt-image?tx=0x… → 1200×630 PNG burn receipt for a BagSwap swap.
 * Used as og:image / twitter:image on /receipt/:tx and by the Download button.
 */
import { ImageResponse } from '@vercel/og'
import { formatYbac, normalizeTxHash } from '../src/lib/burnReceipt.js'
import { cardFonts, ybacLogo } from './_lib/assets.js'
import { buildCard, CARD_HEIGHT, CARD_WIDTH } from './_lib/card.js'
import { cacheControl, cardDataFor, lookupReceipt, type ReceiptLookup } from './_lib/receiptData.js'

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const tx = normalizeTxHash(url.searchParams.get('tx'))
  const lookup: ReceiptLookup = tx ? await lookupReceipt(tx) : { status: 'missing' }
  const data = tx ? cardDataFor(tx, lookup, formatYbac) : ({ kind: 'missing' } as const)
  const image = new ImageResponse(buildCard(data, { ybacLogo: ybacLogo() }) as never, {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    fonts: cardFonts()
  })
  const body = await image.arrayBuffer()
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': tx ? cacheControl(lookup) : 'public, max-age=0, s-maxage=300',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff'
    }
  })
}

/** Some crawlers probe with HEAD before GET. */
export async function HEAD(request: Request): Promise<Response> {
  const res = await GET(request)
  return new Response(null, { status: res.status, headers: res.headers })
}
