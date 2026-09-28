/**
 * GET /receipt/:tx (rewritten to /api/receipt-page?tx=…) → the SPA's index.html with
 * per-receipt title / Open Graph / Twitter tags, so a posted link unfurls with the card.
 * People get the normal app, which renders the receipt page client-side.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  normalizeTxHash,
  pulseScanTxUrl,
  receiptImagePath,
  receiptMeta,
  receiptPath
} from '../src/lib/burnReceipt.js'
import { injectMeta, standalonePage, type PageMeta } from './_lib/html.js'
import { lookupReceipt, type ReceiptLookup } from './_lib/receiptData.js'

let templateCache: string | null = null

async function loadTemplate(origin: string): Promise<string | null> {
  if (templateCache) return templateCache
  try {
    templateCache = readFileSync(join(process.cwd(), 'dist', 'index.html'), 'utf8')
    return templateCache
  } catch {
    /* not bundled; try the deployment's own static file */
  }
  try {
    const res = await fetch(`${origin}/index.html`, { headers: { accept: 'text/html' } })
    const text = res.ok ? await res.text() : ''
    if (text.includes('<div id="root">')) {
      templateCache = text
      return text
    }
  } catch {
    /* fall through */
  }
  return null
}

function txFrom(url: URL): string | null {
  const q = url.searchParams.get('tx')
  if (q) return q
  const match = url.pathname.match(/\/receipt\/([^/?#]+)/)
  return match ? decodeURIComponent(match[1]) : null
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const origin = url.origin
  const tx = normalizeTxHash(txFrom(url))
  const lookup: ReceiptLookup = tx ? await lookupReceipt(tx) : { status: 'missing' }
  const receipt = lookup.status === 'ok' ? lookup.receipt : null
  const copy = receiptMeta(receipt)
  const meta: PageMeta = {
    ...copy,
    url: tx ? `${origin}${receiptPath(tx)}` : `${origin}/`,
    image: tx ? `${origin}${receiptImagePath(tx)}` : `${origin}/og.png?v=2`
  }
  const template = await loadTemplate(origin)
  const html = template
    ? injectMeta(template, meta)
    : standalonePage(meta, { tx, explorer: tx ? pulseScanTxUrl(tx) : null })
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      // The HTML points at this deployment's hashed assets: never cache it in browsers.
      // Vercel's CDN cache is per deployment, so a long s-maxage is safe for confirmed txs.
      'Cache-Control': lookup.status === 'missing' ? 'public, max-age=0, s-maxage=20' : 'public, max-age=0, s-maxage=86400'
    }
  })
}

/** Some crawlers probe with HEAD before GET. */
export async function HEAD(request: Request): Promise<Response> {
  const res = await GET(request)
  return new Response(null, { status: res.status, headers: res.headers })
}
